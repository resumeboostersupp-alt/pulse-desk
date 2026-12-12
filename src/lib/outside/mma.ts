// DRatings (dratings.com, no key) for UFC fights: its own model's win chance for each fighter on an upcoming card,
// with the best sportsbook moneylines it found, in the same page format as its NBA page (parsed in
// basketball-model.ts). At most two requests per question.
//
// Checked 2026-12-01: ESPN's public UFC scoreboard lists the card (fighters, weight class, time) but no odds and no
// model, so it adds nothing here. DRatings' figure is a rating model, not a market, so no chance is set: the read is
// context, shown beside the exchange's price.
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";
import { easternDate, fairPair, powerBeside, gameDateInText } from "./espn.ts";
import { loadDRatingsDay, normName, type DrGame, type DrPage } from "./basketball-model.ts";

/** Anything about a fight other than who wins it: method, rounds, distance, props, futures. */
const NOT_A_WINNER = /go(?:es)? the distance|\bKO\b|\bTKO\b|knock ?out|submission|decision|\bround|method|\bprops?\b|fight next|champion|title holder|\btotal\b|\bover\b|\bunder\b|\bpoints?\b|knockdown|\bfirst\b|significant strikes|takedowns?|weigh-?in|\bmiss weight|retire|\bbonus|performance of the night|fight of the night/i;
const RULES_NOT_WINNER = /\bby (?:KO|TKO|knock ?out|submission|decision|unanimous|split)\b|go(?:es)? the distance|\bin round\b|total rounds|\bwithin \d+ rounds?\b|method of victory/i;
const NOT_UFC = /\b(boxing|bellator|PFL|ONE Championship|BKFC|bare knuckle|Power Slap|Dana White'?s Contender|kickboxing|wrestling|WWE)\b/i;

/**
 * The two fighters a title names: "UFC Fight Night: Israel Adesanya vs. Shara Magomedov (Middleweight, Main Card)",
 * with or without the market's own ": A vs. B" after it. Every "A vs. B" in the title must name the same pair, and
 * each name must have at least two words. Null otherwise.
 */
export function fightPair(title: string): [string, string] | null {
  const plain = (title ?? "").replace(/\s*\([^()]*\)/g, " ").replace(/\?+\s*$/, "");
  const pairs: Array<[string, string]> = [];
  for (const seg of plain.split(/:\s+/)) {
    const parts = seg.split(/\s+vs\.?\s+/i);
    if (parts.length === 1) continue;
    if (parts.length !== 2) return null;
    const a = parts[0].trim();
    const b = parts[1].trim();
    if (a.split(/\s+/).length < 2 || b.split(/\s+/).length < 2) return null;
    pairs.push([a, b]);
  }
  if (!pairs.length) return null;
  const key = (p: [string, string]) => [normName(p[0]), normName(p[1])].sort().join("|");
  return pairs.every((p) => key(p) === key(pairs[0])) ? pairs[0] : null;
}

/** "full" when two names are the same once accents, case and punctuation are set aside; "surname" when only the last word agrees; else null. */
export function nameMatch(a: string, b: string): "full" | "surname" | null {
  const x = normName(a);
  const y = normName(b);
  if (!x || !y) return null;
  if (x === y || x.replace(/ /g, "") === y.replace(/ /g, "")) return "full";
  const lx = x.split(" ").pop();
  const ly = y.split(" ").pop();
  return lx && lx === ly && lx.length >= 3 ? "surname" : null;
}

export type FightMatch = { fight: DrGame; /** Which of the page's two sides the title's first fighter is. */ firstIsA: boolean };

/**
 * The one fight on the page between the title's two fighters, or null. Each fighter must agree with one side of the
 * fight at least by surname, at least one of the two in full (spellings differ: "Mehemmedeli" and "Mahammadali"
 * Osmanli), and exactly one fight on the card may fit. A fight already begun is refused.
 */
export function findFight(pair: [string, string], page: DrPage, now: number): FightMatch | null {
  const hits: FightMatch[] = [];
  for (const f of page.games) {
    for (const firstIsA of [true, false]) {
      const m1 = nameMatch(pair[0], firstIsA ? f.a : f.b);
      const m2 = nameMatch(pair[1], firstIsA ? f.b : f.a);
      if (m1 && m2 && (m1 === "full" || m2 === "full")) hits.push({ fight: f, firstIsA });
    }
  }
  if (hits.length !== 1) return null;
  return Date.parse(hits[0].fight.start) > now ? hits[0] : null;
}

/** Whether a question is, on its words alone, about who wins one UFC fight. */
export function isUfcFight(q: OutsideQuestion): boolean {
  const title = q.title ?? "";
  const text = `${title}\n${q.rules ?? ""}`;
  if (!/sport|ufc|mma|combat/i.test(q.category ?? "") || !/\bUFC\b/.test(`${text}\n${q.category ?? ""}`) || NOT_UFC.test(text)) return false;
  // The title's words outside the brackets (the weight class and card) are what must not name a prop.
  if (NOT_A_WINNER.test(title.replace(/\([^()]*\)/g, " ")) || RULES_NOT_WINNER.test(q.rules ?? "")) return false;
  return !!fightPair(title);
}

const pct = (x: number) => `${(x * 100).toFixed(1).replace(/\.0$/, "")}%`;
const venueName = (v: string) => (/kalshi/i.test(v) ? "Kalshi" : /polymarket/i.test(v) ? "Polymarket" : v || "the exchange");

/** The read for a matched fight. Pure. Null when no outcome of the question is one of the two fighters. */
export function buildFightRead(q: OutsideQuestion, pair: [string, string], m: FightMatch, now: number): OutsideRead | null {
  const f = m.fight;
  const [first, second] = pair;
  const p1 = m.firstIsA ? f.pA : f.pB;
  const p2 = m.firstIsA ? f.pB : f.pA;
  const ml1 = m.firstIsA ? f.mlA : f.mlB;
  const ml2 = m.firstIsA ? f.mlB : f.mlA;
  const priced = (q.outcomes ?? []).flatMap((o) => {
    const is1 = nameMatch(o.label ?? "", first) === "full";
    const is2 = nameMatch(o.label ?? "", second) === "full";
    return is1 !== is2 ? [{ label: o.label, price: o.price, model: is1 ? p1 : p2 }] : [];
  });
  if (!priced.length) return null;
  const venue = venueName(q.venue);
  const gaps = priced
    .filter((o) => typeof o.price === "number" && Number.isFinite(o.price))
    .map((o) => {
      const diff = Math.round(((o.price as number) - o.model) * 1000) / 10;
      return ` ${venue} prices ${o.label} at ${Math.round((o.price as number) * 1000) / 10}¢, ${Math.abs(diff) < 0.5 ? "about the same as" : `${Math.abs(diff)} points ${diff > 0 ? "above" : "below"}`} DRatings' ${pct(o.model)}.`;
    })
    .join("");
  const fair = ml1 && ml2 ? fairPair(ml1, ml2) : null;
  const book = fair ? ` The sportsbook moneylines DRatings shows (${first} ${ml1}, ${second} ${ml2}) work out to ${first} ${pct(fair[0])} with the bookmaker's cut taken out.${powerBeside(ml1, ml2, first, 0, pct)}` : "";
  const spelled = [f.a, f.b].some((n) => !pair.some((p) => nameMatch(p, n) === "full")) ? ` DRatings spells the card as ${f.a} vs ${f.b}.` : "";
  return {
    id: "dratings-ufc",
    source: "DRatings (UFC model)",
    url: `https://www.dratings.com${f.path}`,
    label: `DRatings' UFC model: chance each fighter wins ${first} vs ${second}`,
    value: `${first} ${pct(p1)}, ${second} ${pct(p2)}`,
    detail:
      `DRatings is an independent ratings site; its model rates fighters from their past results.${gaps}${book}${spelled}` +
      " It is a rating model, not a market: it does not see a short-notice opponent change, a missed weight or an injury, and fight ratings rest on few bouts, so they are rougher than team ratings.",
    asOf: new Date(now).toISOString(),
  };
}

export const mmaReader: OutsideReader = async (question, now) => {
  try {
    if (!isUfcFight(question)) return [];
    const pair = fightPair(question.title ?? "") as [string, string];
    // An outcome must be one of the two fighters before anything is asked.
    if (!(question.outcomes ?? []).some((o) => nameMatch(o.label ?? "", pair[0]) === "full" || nameMatch(o.label ?? "", pair[1]) === "full")) return [];
    const ref = question.closesAt ? easternDate(question.closesAt) : easternDate(now);
    const day = gameDateInText(question.rules ?? "", ref) ?? ref;
    const got = await loadDRatingsDay("ufc-mma-predictions", day, now);
    if (!got) return [];
    const m = findFight(pair, got.page, now);
    if (!m) return [];
    const read = buildFightRead(question, pair, m, now);
    return read ? [read] : [];
  } catch {
    return [];
  }
};

export default mmaReader;
