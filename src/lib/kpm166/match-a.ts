// kpm166, first program: the game and the side a question is about, from the words a person reads: its title, its outcome, and
// the sport and day in its rule. It knows nothing of tickers or team codes; the second program (match-b.ts) knows nothing of
// this file. A line is used only where both say the same. Pure.
import { easternDay } from "../sports-slate.ts";
import { RULE } from "./ids.ts";
import type { GameLine, Sport } from "./lines.ts";
import type { GameQ, Said, Side } from "./question.ts";

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’'`.]/g, "").replace(/ø/gi, "o").replace(/ß/g, "ss").toLowerCase();
const tokens = (s: string) => plain(s).replace(/&/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && w !== "and");
const WOMEN = /\bwom[ae]n|\(w\)|\bladies\b|\bwnba\b/i;
/** Reserve and youth sides are other teams. */
const mark = (s: string) => /(?:\bu-?\d\d\b|\bunder[- ]\d\d\b)/i.exec(s)?.[0].replace(/\D/g, "") ?? (/\b(?:B|II|III|reserves?|academy|castilla)\s*$/.test(s.trim()) ? "b" : "");

const DAYS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
/** "scheduled for Dec 30, 2026 at 9:05 PM EST": the New York day, and the time where the rule gives one. */
export function saidDay(rule: string): { day: string; minutes: number | null } | null {
  const m = /scheduled for ([A-Z][a-z]{2})[a-z]* (\d{1,2}), (\d{4})(?: at (\d{1,2}):(\d{2}) (AM|PM) E[SD]?T)?/.exec(rule);
  const month = m ? DAYS.indexOf(m[1].toLowerCase()) + 1 : 0;
  if (!m || !month) return null;
  return { day: `${m[3]}-${String(month).padStart(2, "0")}-${m[2].padStart(2, "0")}`, minutes: m[4] ? (Number(m[4]) % 12) * 60 + Number(m[5]) + (m[6] === "PM" ? 720 : 0) : null };
}
const SPORT_WORDS: Array<[RegExp, Sport]> = [
  [/\bsoccer\b/i, "soccer"], [/basketball/i, "basketball"], [/pro football|college football/i, "football"], [/\bNHL\b|\bhockey\b/i, "hockey"],
  [/pro baseball|\bMLB\b/i, "baseball"], [/\bcricket\b/i, "cricket"], [/\b(?:UFC|MMA|boxing)\b/i, "fight"],
];
const NYT = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** A start's New York day and minute, kept: the same few starts are asked about for every question. */
const starts = new Map<string, { t: number; day: string; minutes: number }>();
function startAt(iso: string) {
  let s = starts.get(iso);
  if (!s) {
    const t = Date.parse(iso), [h, m] = NYT.format(t).split(":").map(Number);
    s = { t, day: easternDay(t), minutes: h * 60 + m };
    if (starts.size > 20_000) starts.clear();
    starts.set(iso, s);
  }
  return s;
}

type Read = { a: string; b: string; pick: string | "draw"; sport: Sport | null; women: boolean; day: { day: string; minutes: number | null } | null; start: number | null };
export function readTitle(q: GameQ): Read | { no: string } {
  const rule = q.rule ?? "";
  // Kalshi repeats the two codes and the day in brackets at the end.
  let title = q.event.replace(/\s*\([^()]*(?:\bvs?\b|\bat\b)[^()]*(?:\([^()]*\))?\s*\)\s*$/i, "").trim();
  if (/^e[A-Z]/.test(title) || /\be(?:Soccer|Basketball|Football|Sports)\b/.test(rule)) return { no: "a computer game" };
  title = title.replace(/: Regulation Time Moneyline$/i, "").replace(/^(?!.*\bvs?\b.*:)[^:]{3,40}:\s+(?=.*\bvs?\b)/i, "");
  if (/:|\s-\s|\bo\/u\b|\bspread\b|\btotal\b|\bmarkets\b/i.test(title)) return { no: "not the winner of the whole game" };
  if (/\bby \d+(?:\.\d)? or more|\bcombine|\bmore than \d|\bat least \d|first half|first quarter|\bset \d|\bmap \d/i.test(rule)) return { no: "not the winner of the whole game" };
  const sides = title.split(/\s+(?:vs\.?|at)\s+/i);
  if (sides.length !== 2 || !sides[0] || !sides[1]) return { no: "no two sides in the title" };
  const outcome = q.outcome.replace(/^Reg Time:\s*/i, "").trim(), same = (x: string) => plain(x).trim() === plain(outcome).trim();
  const pick = /^(?:tie|draw)\b/i.test(outcome) ? "draw" : same(sides[0]) || same(sides[1]) ? outcome : null;
  if (!pick) return { no: "the outcome is neither side" };
  const sport = q.venue === "kalshi" ? SPORT_WORDS.find(([re]) => re.test(rule))?.[1] ?? null : null;
  if (q.venue === "kalshi" && !sport) return { no: "a sport on none of the lists" };
  const t = Date.parse(q.game ?? q.closes ?? "");
  return { a: sides[0], b: sides[1], pick, sport, women: WOMEN.test(`${q.event} ${rule}`), day: q.venue === "kalshi" ? saidDay(rule) : null, start: q.venue === "kalshi" || !Number.isFinite(t) ? null : t };
}

/** Words that make a longer school name another school's. */
const OTHER = new Set("state st tech am a m college university wesleyan christian baptist southern northern eastern western central upstate international valley union pacific fl oh".split(" "));
/** What the exchanges call a school in other words than the lists. Written for this program alone. */
const SCHOOL: Record<string, string> = {
  uconn: "connecticut", "ole miss": "mississippi", "nc state": "north carolina state", "north carolina st": "north carolina state", umass: "massachusetts", "miami fl": "miami", "miami oh": "miami ohio", "st johns": "saint johns", "saint marys": "st marys",
  "iu indy": "iu indianapolis", "tennessee martin": "ut martin", "louisiana monroe": "ul monroe", pitt: "pittsburgh", "the citadel": "citadel", "loyola chicago": "loyola chi", "siu edwardsville": "siue",
};
/** Clubs one side writes short. Written for this program alone. */
const CLUB: Record<string, string> = { psg: "paris saint germain", wolves: "wolverhampton wanderers", "west bromwich": "west bromwich albion", "nott m forest": "nottingham forest", "man city": "manchester city", "man united": "manchester united", "ath madrid": "atletico madrid", "ath bilbao": "athletic bilbao", espanol: "espanyol" };
const FILL = new Set("fc cf afc ac as sc ss ssc us ud cd rcd sd sv vfb vfl tsg fk sk if bk kk bc cb club de la the saudi 1 04 05 07 09 1899".split(" "));

const kept = new Map<string, 0 | 2 | 3>();
/** The same, kept: a list's names come up for every question of its day. */
export function fits(side: string, team: string, names: GameLine["names"]): 0 | 2 | 3 {
  const key = `${names}~${side}~${team}`, had = kept.get(key);
  if (had != null) return had;
  const got = fitOf(side, team, names);
  if (kept.size > 100_000) kept.clear();
  kept.set(key, got);
  return got;
}
/** 3: the same name. 2: one is the other with a place or a nickname more. 0: not this team. */
function fitOf(side: string, team: string, names: GameLine["names"]): 0 | 2 | 3 {
  if (mark(side) !== mark(team)) return 0;
  const base = (s: string) => s.replace(/\s*\(w\)\s*$/i, "");
  let s = tokens(base(side)), t = tokens(base(team));
  if (names.startsWith("school")) {
    const known = (x: string[]) => {
      // "St." at the end of a name is State, at its start Saint.
      const st = x.map((w, i) => (w === "st" ? (i === 0 ? "saint" : "state") : w));
      for (let n = Math.min(4, st.length); n > 0; n -= 1) { const to = SCHOOL[st.slice(0, n).join(" ")] ?? SCHOOL[x.slice(0, n).join(" ")]; if (to) return [...to.split(" "), ...st.slice(n)].map((w, i) => (w === "st" ? (i === 0 ? "saint" : "state") : w)); }
      return st;
    };
    s = known(s); t = known(t);
    if (s.join(" ") === t.join(" ")) return 3;
    const [short, long] = s.length < t.length ? [s, t] : [t, s], rest = long.slice(short.length);
    return short.length && rest.length <= 2 && short.every((w, i) => long[i] === w) && !OTHER.has(rest[0]) ? 2 : 0;
  }
  if (names === "pro") {
    if (s.join(" ") === t.join(" ")) return 3;
    // "Los Angeles C" and "New York I": the last letter begins the nickname.
    if (s.length > 1 && s[s.length - 1].length === 1) return s.slice(0, -1).every((w, i) => t[i] === w) && (t[s.length - 1] ?? "").startsWith(s[s.length - 1]) ? 2 : 0;
    return s.length && s.length < t.length && (s.every((w, i) => t[i] === w) || s.every((w, i) => t[t.length - s.length + i] === w)) ? 2 : 0;
  }
  const club = (x: string[]) => { const kept = x.filter((w) => !FILL.has(w)), k = (CLUB[kept.join(" ")] ?? CLUB[x.join(" ")] ?? kept.join(" ")); return k.split(" ").filter(Boolean); };
  s = club(s); t = club(t);
  if (!s.length || !t.length) return 0;
  if ([...s].sort().join(" ") === [...t].sort().join(" ")) return 3;
  const [few, many] = s.length < t.length ? [s, t] : [t, s];
  return few.join("").length >= 4 && few.every((w) => many.includes(w)) ? 2 : 0;
}

export function matchA(q: GameQ, lines: readonly GameLine[]): Said {
  const r = readTitle(q);
  if ("no" in r) return r;
  const hits: Array<{ line: number; way: 1 | -1; score: number }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i], { t, day, minutes } = startAt(l.start);
    if (r.sport ? r.sport !== l.sport : r.start == null || Math.abs(r.start - t) > RULE.startMin * 60_000) continue;
    if (r.women !== l.women || (r.pick === "draw" && l.p[1] == null)) continue;
    if (r.sport && (!r.day || day !== r.day.day || (r.day.minutes != null && Math.abs(minutes - r.day.minutes) > RULE.startMin))) continue;
    if (l.sport === "soccer" && r.sport && !/90 minutes/.test(q.rule ?? "")) continue;
    const ah = fits(r.a, l.home, l.names), ba = fits(r.b, l.away, l.names), aa = fits(r.a, l.away, l.names), bh = fits(r.b, l.home, l.names);
    const one = ah && ba ? ah + ba : 0, two = aa && bh ? aa + bh : 0;
    if (one === two) { if (one) return { unsure: "both sides fit both teams" }; continue; }
    hits.push(one > two ? { line: i, way: 1, score: one } : { line: i, way: -1, score: two });
  }
  if (!hits.length) return { unsure: "on none of the lists" };
  if (hits.length > 1) return { unsure: "two games fit" };
  const [h] = hits, first = plain(r.pick).trim() === plain(r.a).trim();
  const side: Side = r.pick === "draw" ? "draw" : first === (h.way === 1) ? "home" : "away";
  return { line: h.line, side };
}
