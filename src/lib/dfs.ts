// DFS salaries and player pools: the pure part. Reads a Daily Fantasy Fuel projections page, works out DraftKings
// points from box scores by DraftKings' published scoring, and scores the registered forward test
// 2026-12-07-dfs-projection-vs-salary-forward (does DFF's projection rank actual DraftKings points better than the
// salary alone). No network and no database here; dfs.server.ts does the reading and storing.
//
// Source: www.dailyfantasyfuel.com/<sport>/projections/<site>. Server-rendered HTML; each player is a
// <tr class="projections-listing"> carrying data- attributes. The page shows the CURRENT slate only, and to a visitor
// without an account only the top 25 players by DFF's own projection ("Log in or create a free account to see all
// players"). This site never signs in, so the pool it holds is those 25. DraftKings itself is never asked anything.
//
// The projection on the page is DFF's own (theirs), not this site's, and it is untested until the register says
// otherwise. Nothing here is a pick, a lineup or advice.

export type DfsSport = "nfl" | "nba" | "nhl" | "mlb";
export type DfsSite = "draftkings" | "fanduel";
export const DFS_SPORTS: readonly DfsSport[] = ["nfl", "nba", "nhl", "mlb"];
export const DFS_SITES: readonly DfsSite[] = ["draftkings", "fanduel"];
export const SPORT_NAME: Record<DfsSport, string> = { nfl: "NFL", nba: "NBA", nhl: "NHL", mlb: "MLB" };
export const SITE_NAME: Record<DfsSite, string> = { draftkings: "DraftKings", fanduel: "FanDuel" };
export const DFF_HOST = "www.dailyfantasyfuel.com";
export const DFF_SOURCE = "Daily Fantasy Fuel (dailyfantasyfuel.com)";
export const dffUrl = (sport: DfsSport, site: DfsSite) => `https://${DFF_HOST}/${sport}/projections/${site}`;
/** How many players the page shows without an account. */
export const DFF_PUBLIC_ROWS = 25;

export type DffPlayer = {
  playerId: string;
  name: string;
  firstName: string;
  lastName: string;
  pos: string;
  posAlt: string;
  team: string;
  opp: string;
  /** "vs" at home, "@" away. */
  loc: string;
  spread: number | null;
  overUnder: number | null;
  rest: number | null;
  inj: string;
  /** DFF's implied team total for the game (data-proj_score). */
  teamTotal: number | null;
  salary: number | null;
  oppRank: number | null;
  l5: number | null;
  l10: number | null;
  szn: number | null;
  /** DFF's projected fantasy points (data-ppg_proj): theirs. */
  proj: number | null;
  /** DFF's projected points per $1,000 of salary (data-value_proj). */
  value: number | null;
  starter: number | null;
  depthRank: number | null;
  week: number | null;
  startDate: string | null;
  /** Every other data- field, as given (NHL reg_line and pp_line, and anything the page adds later). */
  extra: Record<string, string>;
};

export type DffPage = {
  sport: DfsSport;
  site: DfsSite;
  /** The slate's day (the page's url_start_date, else the first player's start_date), YYYY-MM-DD; null when none. */
  slateDate: string | null;
  /** The page's own slate code (window.url); "" when absent. */
  slateId: string;
  teamCount: number | null;
  /** The page's own "Updated At" time (ISO), null when absent. */
  dffUpdatedAt: string | null;
  players: DffPlayer[];
  /** The page says the rest of the players need an account. */
  loginWall: boolean;
};

const KNOWN = new Set(["start_date", "week", "name", "fn", "ln", "pos", "pos_alt", "team", "opp", "loc", "spread", "ou", "rest", "inj", "proj_score", "salary", "opp_rank", "l5_avg", "l10_avg", "szn_avg", "ppg_proj", "value_proj", "player_id", "starter_flag", "depth_rank"]);

const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();

const numOf = (s: string | undefined): number | null => {
  if (s == null) return null;
  const t = s.trim().replace(/^\+/, "");
  if (t === "" || t === "-" || t === "--") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const intOf = (s: string | undefined): number | null => {
  const n = numOf(s);
  return n == null ? null : Math.round(n);
};
const dayOf = (s: string | undefined | null): string | null => (s && /^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? s.trim() : null);
const windowVar = (html: string, name: string): string | null => {
  const m = html.match(new RegExp(`window\\.${name}\\s*=\\s*'([^']*)'`));
  return m ? m[1] : null;
};

/** The data- attributes of one <tr ... projections-listing ...> tag. */
export function rowAttributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/data-([a-z0-9_]+)\s*=\s*"([^"]*)"/gi)) out[m[1].toLowerCase()] = decode(m[2]);
  return out;
}

export function playerOf(a: Record<string, string>): DffPlayer | null {
  const name = a.name ?? [a.fn, a.ln].filter(Boolean).join(" ");
  const playerId = (a.player_id ?? "").trim();
  if (!name || !playerId) return null;
  const extra: Record<string, string> = {};
  for (const [k, v] of Object.entries(a)) if (!KNOWN.has(k)) extra[k] = v;
  return {
    playerId,
    name,
    firstName: a.fn ?? "",
    lastName: a.ln ?? "",
    pos: (a.pos ?? "").toUpperCase(),
    posAlt: (a.pos_alt ?? "").toUpperCase(),
    team: (a.team ?? "").toUpperCase(),
    opp: (a.opp ?? "").toUpperCase(),
    loc: a.loc ?? "",
    spread: numOf(a.spread),
    overUnder: numOf(a.ou),
    rest: intOf(a.rest),
    inj: a.inj ?? "",
    teamTotal: numOf(a.proj_score),
    salary: intOf(a.salary),
    oppRank: intOf(a.opp_rank),
    l5: numOf(a.l5_avg),
    l10: numOf(a.l10_avg),
    szn: numOf(a.szn_avg),
    proj: numOf(a.ppg_proj),
    value: numOf(a.value_proj),
    starter: intOf(a.starter_flag),
    depthRank: intOf(a.depth_rank),
    week: intOf(a.week),
    startDate: dayOf(a.start_date),
    extra,
  };
}

/** Whether an answer is a bot check rather than the page (Cloudflare and the like). */
export function isChallenge(status: number, html: string): boolean {
  if (status === 503 && /cloudflare|captcha|challenge/i.test(html)) return true;
  return /<title>\s*just a moment|cf-chl-|challenge-platform|cf_chl_opt|attention required! \| cloudflare|verify you are human/i.test(html);
}

/**
 * Reads one DFF projections page. Null when the answer is not a DFF projections page at all (a different page, an
 * error page). A page for a day with no slate (MLB in the off-season) reads as a page with no players.
 */
export function parseDffPage(html: string, sport: DfsSport, site: DfsSite): DffPage | null {
  const pageSport = windowVar(html, "sport");
  if (!pageSport || pageSport.toLowerCase() !== sport) return null;
  const pagePlatform = windowVar(html, "platform");
  if (pagePlatform && pagePlatform.toLowerCase() !== site) return null;
  const players: DffPlayer[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<tr\b[^>]*\bprojections-listing\b[^>]*>/g)) {
    const p = playerOf(rowAttributes(m[0]));
    if (p && !seen.has(p.playerId)) {
      seen.add(p.playerId);
      players.push(p);
    }
  }
  const updated = html.match(/itemprop="dateModified"\s+datetime="([^"]+)"/)?.[1] ?? null;
  const updatedMs = updated ? Date.parse(updated) : NaN;
  return {
    sport,
    site,
    slateDate: dayOf(windowVar(html, "url_start_date")) ?? players.find((p) => p.startDate)?.startDate ?? null,
    slateId: windowVar(html, "url") ?? "",
    teamCount: intOf(windowVar(html, "team_count") ?? undefined),
    dffUpdatedAt: Number.isFinite(updatedMs) ? new Date(updatedMs).toISOString() : null,
    players,
    loginWall: /to see all players/i.test(html),
  };
}

// ---------------------------------------------------------------- names and teams

/** "Marvin Mims Jr.", "marvin mims" and "Marvin  Mims" are one key; accents dropped. */
export function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.'’`,]/g, "")
    .replace(/-/g, " ")
    .replace(/\s+(jr|sr|ii|iii|iv|v)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** DFF team codes that differ from nflverse's. */
const NFL_TEAM: Record<string, string> = { LAR: "LA", JAC: "JAX", WSH: "WAS", LVR: "LV", OAK: "LV", SD: "LAC", STL: "LA", ARZ: "ARI", GNB: "GB", KAN: "KC", NOR: "NO", NWE: "NE", SFO: "SF", TAM: "TB", CLV: "CLE", BLT: "BAL", HST: "HOU" };
/** DFF team codes that differ from the NHL's own. */
const NHL_TEAM: Record<string, string> = { LA: "LAK", SJ: "SJS", NJ: "NJD", TB: "TBL", VEG: "VGK", LV: "VGK", MON: "MTL", CLS: "CBJ", WAS: "WSH", CAL: "CGY", NAS: "NSH", ARI: "UTA", UTAH: "UTA" };
export const nflTeam = (t: string) => NFL_TEAM[t.toUpperCase()] ?? t.toUpperCase();
export const nhlTeam = (t: string) => NHL_TEAM[t.toUpperCase()] ?? t.toUpperCase();

// ---------------------------------------------------------------- DraftKings scoring (classic contests)

/** One player's NFL game, from nflverse's weekly player statistics. */
export type NflLine = {
  passYds: number;
  passTd: number;
  int: number;
  rushYds: number;
  rushTd: number;
  rec: number;
  recYds: number;
  recTd: number;
  fumLost: number;
  twoPt: number;
  /** Punt, kick and field-goal return touchdowns. */
  stTd: number;
  /** Own fumble recovered for a touchdown. */
  fumRecTd: number;
};

/**
 * DraftKings NFL classic offense: passing 0.04 a yard, 4 a touchdown, -1 an interception, +3 at 300 yards; rushing
 * and receiving 0.1 a yard, 6 a touchdown, +3 at 100 yards; 1 a catch; 6 a return or fumble-recovery touchdown;
 * -1 a fumble lost; 2 a two-point conversion. Defenses and kickers are not scored here (nflverse's player file has
 * no team-defense line).
 */
export function dkNflPoints(s: NflLine): number {
  const pts =
    s.passYds * 0.04 + s.passTd * 4 - s.int + (s.passYds >= 300 ? 3 : 0) +
    s.rushYds * 0.1 + s.rushTd * 6 + (s.rushYds >= 100 ? 3 : 0) +
    s.rec + s.recYds * 0.1 + s.recTd * 6 + (s.recYds >= 100 ? 3 : 0) +
    (s.stTd + s.fumRecTd) * 6 - s.fumLost + s.twoPt * 2;
  return Math.round(pts * 100) / 100;
}

export type NhlSkaterLine = { goals: number; assists: number; sog: number; blocks: number };
export type NhlGoalieLine = { decision: string | null; saves: number; goalsAgainst: number; toiSeconds: number };

/**
 * DraftKings NHL skaters: goal 8.5, assist 5, shot on goal 1.5, blocked shot 1.3; +3 for a hat trick, for 5 or more
 * shots, for 3 or more blocks and for 3 or more points. The short-handed point bonus (+2) and shootout goals (+1.5)
 * are left out: the NHL box score this site reads does not carry them, so a few skaters score slightly low.
 */
export function dkNhlSkater(s: NhlSkaterLine): number {
  const pts = s.goals * 8.5 + s.assists * 5 + s.sog * 1.5 + s.blocks * 1.3 + (s.goals >= 3 ? 3 : 0) + (s.sog >= 5 ? 3 : 0) + (s.blocks >= 3 ? 3 : 0) + (s.goals + s.assists >= 3 ? 3 : 0);
  return Math.round(pts * 100) / 100;
}

/** DraftKings NHL goalies: win 6, save 0.7, goal against -3.5, overtime loss 2, shutout +4 (whole game), 35+ saves +3. */
export function dkNhlGoalie(g: NhlGoalieLine): number {
  const d = (g.decision ?? "").toUpperCase();
  const shutout = g.goalsAgainst === 0 && g.toiSeconds >= 60 * 60 && d !== "";
  const pts = (d === "W" ? 6 : 0) + (d === "O" ? 2 : 0) + g.saves * 0.7 - g.goalsAgainst * 3.5 + (shutout ? 4 : 0) + (g.saves >= 35 ? 3 : 0);
  return Math.round(pts * 100) / 100;
}

/** "63:05" as seconds; 0 when unreadable. */
export const toiSeconds = (toi: string | null | undefined): number => {
  const m = String(toi ?? "").match(/^(\d+):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};

// ---------------------------------------------------------------- the forward test

export const DFS_REGISTER_ID = "2026-12-07-dfs-projection-vs-salary-forward";
/** Slates per sport the verdict is read at: the first 20 graded DraftKings slates in slate order, no more, no fewer. */
export const DFS_MIN_SLATES = 20;
/** Fewest scored players a slate needs to count. */
export const DFS_MIN_PLAYERS = 10;
/** The salary-only baseline's points per $1,000 before any slate of that sport is graded (written down in advance). */
export const K_PRIOR: Record<DfsSport, number> = { nfl: 2.0, nba: 4.5, nhl: 1.5, mlb: 1.8 };
/** Sports this site can grade: a free box-score source it already reads exists (nflverse; api-web.nhle.com). */
export const GRADED_SPORTS: readonly DfsSport[] = ["nfl", "nhl"];

/** Ranks with ties averaged (1-based). */
export function ranks(xs: readonly number[]): number[] {
  const order = xs.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const out = new Array<number>(xs.length);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1].x === order[i].x) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[order[k].i] = r;
    i = j + 1;
  }
  return out;
}

/** Spearman's rank correlation (Pearson on tie-averaged ranks); null with fewer than 3 pairs or no spread. */
export function spearman(xs: readonly number[], ys: readonly number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const rx = ranks(xs.slice(0, n));
  const ry = ranks(ys.slice(0, n));
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (rx[i] - mx) * (ry[i] - my);
    sxx += (rx[i] - mx) ** 2;
    syy += (ry[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

export type ScoredPlayer = { proj: number; salary: number; actual: number };
export type SlateScore = { n: number; rhoProj: number | null; rhoSalary: number | null; maeProj: number | null; maeSalary: number | null; sumActual: number; sumSalary: number };

/** One slate: DFF's projection and the salary-only baseline (salary / 1000 x k) against actual DraftKings points. */
export function scoreSlate(players: readonly ScoredPlayer[], k: number): SlateScore {
  const ok = players.filter((p) => Number.isFinite(p.proj) && Number.isFinite(p.salary) && p.salary > 0 && Number.isFinite(p.actual));
  const n = ok.length;
  const actual = ok.map((p) => p.actual);
  const mae = (pred: (p: ScoredPlayer) => number) => (n ? ok.reduce((a, p) => a + Math.abs(pred(p) - p.actual), 0) / n : null);
  return {
    n,
    rhoProj: spearman(ok.map((p) => p.proj), actual),
    rhoSalary: spearman(ok.map((p) => p.salary), actual),
    maeProj: mae((p) => p.proj),
    maeSalary: mae((p) => (p.salary / 1000) * k),
    sumActual: ok.reduce((a, p) => a + p.actual, 0),
    sumSalary: ok.reduce((a, p) => a + p.salary, 0),
  };
}

/** The baseline's points per $1,000 for a new slate: pooled over the sport's EARLIER graded slates, else the prior. */
export function baselineK(sport: DfsSport, earlier: ReadonlyArray<{ sumActual: number; sumSalary: number }>): number {
  const a = earlier.reduce((s, x) => s + x.sumActual, 0);
  const b = earlier.reduce((s, x) => s + x.sumSalary, 0);
  return b > 0 && a > 0 ? (a / b) * 1000 : K_PRIOR[sport];
}

export type GradedSlate = { slateDate: string; slateId: string; rhoProj: number | null; rhoSalary: number | null; maeProj: number | null; maeSalary: number | null; n: number };

const tStat = (xs: readonly number[]): number | null => {
  const n = xs.length;
  if (n < 2) return null;
  const m = xs.reduce((a, b) => a + b, 0) / n;
  const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  return v > 0 ? m / Math.sqrt(v / n) : null;
};
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** The entry's last day. */
export const DFS_JUDGE_BY = "2027-12-31";

export type SportVerdict = {
  sport: DfsSport;
  /** Graded slates that count (both correlations and both errors present, at least DFS_MIN_PLAYERS players). */
  counted: number;
  /** The slates the verdict reads: the first DFS_MIN_SLATES counted, in slate order. */
  used: number;
  meanRhoGain: number | null;
  tRho: number | null;
  meanMaeGain: number | null;
  tMae: number | null;
  state: "running" | "passed" | "did not pass" | "too few to tell";
  said: string;
};

/**
 * The registered rule, per sport: over the FIRST 20 counted DraftKings slates, DFF's projection passes when the
 * per-slate gain in rank correlation (DFF minus salary) averages above 0 with t >= 2 AND the per-slate gain in mean
 * absolute error (salary baseline minus DFF) averages above 0 with t >= 2. Fewer than 20: running, and from 2027-12-31
 * too few to tell (algo12: that last day was not in the code).
 */
export function sportVerdict(sport: DfsSport, slates: readonly GradedSlate[], today = ""): SportVerdict {
  const counted = slates
    .filter((s) => s.n >= DFS_MIN_PLAYERS && s.rhoProj != null && s.rhoSalary != null && s.maeProj != null && s.maeSalary != null)
    .sort((a, b) => (a.slateDate === b.slateDate ? a.slateId.localeCompare(b.slateId) : a.slateDate.localeCompare(b.slateDate)));
  const used = counted.slice(0, DFS_MIN_SLATES);
  const rho = used.map((s) => s.rhoProj! - s.rhoSalary!);
  const mae = used.map((s) => s.maeSalary! - s.maeProj!);
  const meanRhoGain = mean(rho);
  const meanMaeGain = mean(mae);
  const tRho = tStat(rho);
  const tMae = tStat(mae);
  const name = SPORT_NAME[sport];
  if (used.length < DFS_MIN_SLATES && today >= DFS_JUDGE_BY) {
    return { sport, counted: counted.length, used: used.length, meanRhoGain, tRho, meanMaeGain, tMae, state: "too few to tell", said: `${name}: too few to tell, ${counted.length} graded slates by ${DFS_JUDGE_BY} of the ${DFS_MIN_SLATES} needed.` };
  }
  if (used.length < DFS_MIN_SLATES) {
    return { sport, counted: counted.length, used: used.length, meanRhoGain, tRho, meanMaeGain, tMae, state: "running", said: `${name}: ${counted.length} of ${DFS_MIN_SLATES} graded slates so far; nothing is decided until ${DFS_MIN_SLATES}.` };
  }
  const pass = meanRhoGain! > 0 && (tRho ?? 0) >= 2 && meanMaeGain! > 0 && (tMae ?? 0) >= 2;
  const f = (x: number | null, d = 2) => (x == null ? "–" : x.toFixed(d));
  return {
    sport,
    counted: counted.length,
    used: used.length,
    meanRhoGain,
    tRho,
    meanMaeGain,
    tMae,
    state: pass ? "passed" : "did not pass",
    said: `${name}, first ${DFS_MIN_SLATES} slates: rank correlation gain ${f(meanRhoGain, 3)} (t ${f(tRho)}), error gain ${f(meanMaeGain)} points (t ${f(tMae)}). ${pass ? "DFF's projection beat the salary alone on both." : "DFF's projection did not beat the salary alone on both measures."}`,
  };
}

/** tabs7: recent form, the last-5 average minus the season average, in fantasy points (one decimal); null without both. */
export function formGap(l5: number | null | undefined, szn: number | null | undefined): number | null {
  if (l5 == null || szn == null || !Number.isFinite(l5) || !Number.isFinite(szn)) return null;
  return Math.round((l5 - szn) * 10) / 10;
}
/** Points per $1,000 of salary; null when either is missing. */
export const perThousand = (points: number | null | undefined, salary: number | null | undefined): number | null =>
  points != null && salary != null && Number.isFinite(points) && salary > 0 ? Math.round((points / salary) * 1000 * 100) / 100 : null;

/** The US Eastern calendar day of an instant, YYYY-MM-DD. */
export function easternDate(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}

/** The position filter's choices for a slate: the positions present, in the sport's usual order. */
export function positionsOf(sport: DfsSport, players: ReadonlyArray<{ pos: string }>): string[] {
  const order: Record<DfsSport, string[]> = { nfl: ["QB", "RB", "WR", "TE", "K", "DST"], nba: ["PG", "SG", "SF", "PF", "C"], nhl: ["C", "W", "LW", "RW", "D", "G"], mlb: ["SP", "RP", "P", "C", "1B", "2B", "3B", "SS", "OF"] };
  const have = new Set(players.map((p) => p.pos).filter(Boolean));
  const known = order[sport].filter((p) => have.has(p));
  return [...known, ...[...have].filter((p) => !order[sport].includes(p)).sort()];
}
