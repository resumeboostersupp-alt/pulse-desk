// card33: ten made-up ends of a bet, one open card and one evening's list, for the reading test. No team, price, rule or end here is real.
// Written before any new word was. Every card comes out of the site's own card maker and its own rule for a card shown before.
const R = process.cwd().replace(/\/$/, ""), lib = (p) => import(`${R}/src/lib/${p}.ts`);
const [{ cardOf, laterState }, { madeUp, madeUpLive }, { madeNba }, { nbaMaker }, { ruleLine }, { JUDGE }, { NBA_JUDGE }] = await Promise.all(["kpm157/card", "kpm157/made-up", "card7/made-up", "card7/cards", "card20/rules", "kpm157/kinds", "card7/ids"].map(lib));
/** 7:12 p.m. in New York: once before the day the results are counted, once long after it. */
export const BEFORE = Date.parse("2027-01-15T00:12:00Z"), AFTER = Date.parse("2030-01-11T00:12:00Z");
const MIN = 60_000, got = (r) => { if (!r.card) throw new Error(JSON.stringify(r)); return r.card; }, both = (q) => ({ yes: q, no: q });
let n = 0;
const game = (away, home) => ({ id: `END-${++n}`, eventKey: `${away}|${home}`, event: `${away} at ${home}` });
const hockey = (t, away, home, x = {}) => got(cardOf(madeUp({ ...game(away, home), what: both(`Will the ${home} beat the ${away} by 2 goals or more?`), ...x }, t), t));
const live = (t, away, home, x = {}) => got(cardOf(madeUpLive({ ...game(away, home), what: both(`Will the ${home} beat the ${away}?`), score: `${home} 2, ${away} 1`, ...x }, t), t));
const nba = (t, away, home, x = {}) => got(nbaMaker(new Set())(madeNba({ ...game(away, home), what: both(`Will the ${home} beat the ${away} by 4 points or more?`), ...x }, t), t));
/** The card once its end has passed: `free`, the day of the count has been; `won`, the stored result or null. */
const over = (c, free, won, day = JUDGE.on) => laterState(c, Date.parse(c.endsAt), null, day, free, won);
const poly = { venue: "polymarket", pick: { yes: '"Hawks"', no: '"Otters"' } };
const view = (o) => ({ at: new Date(BEFORE).toISOString(), cards: [], past: [], why: "", when: "", soFar: { cards: 3, games: 2, over: 1 }, nbaSoFar: { cards: 1, games: 1, over: 0 }, ...o });
const page = (k, heard, card, now, rule, easy = false) => ({ n: k, heard, card, now, view: view({ easy, rules: { [`${card.venue}|${card.id}`]: ruleLine("game", card.venue, rule == null ? undefined : { rule, terms: null }) } }) });
const late = 400 * MIN;
const TIE = "If the game ends in a tie, this market will resolve 50-50.", MOVED = "If this game is postponed, the market will remain open and close after the rescheduled game has finished (within two weeks).", FAIR = "If the game is cancelled, the market will resolve to a fair market price.", HALF = "If the game is canceled entirely, with no make-up game, this market will resolve 50-50.";
const c10 = hockey(BEFORE, "Moose", "Rams");
export const ENDS = [
  page(1, "The game has been played.", over(hockey(AFTER, "Foxes", "Bears"), true, true), AFTER + late, null),
  page(2, "The game has been played.", over(nba(AFTER, "Wolves", "Kings"), true, false, NBA_JUDGE.on), AFTER + late, null),
  page(3, "The game ended in a tie.", over(hockey(AFTER, "Otters", "Hawks", poly), true, null), AFTER + late, TIE),
  page(4, "The game was decided by a goal in overtime.", over(live(AFTER, "Seals", "Crows"), true, true), AFTER + late, "The winner is taken from the final score (including overtime)."),
  page(5, "The game was decided by a goal in overtime.", over(live(AFTER, "Goats", "Lynx"), true, false), AFTER + late, "The winner is taken from the score of normal time (excluding overtime).", true),
  page(6, "The game was put off. It will be played on Saturday.", over(hockey(BEFORE, "Otters", "Hawks", poly), false, null), BEFORE + late, `${MOVED} ${HALF}`, true),
  page(7, "The game was called off for good.", over(hockey(BEFORE, "Foxes", "Bears"), false, null), BEFORE + late, `${MOVED} ${FAIR}`),
  page(8, "The game was called off for good.", over(hockey(AFTER, "Otters", "Hawks", poly), true, null), AFTER + late, HALF, true),
  page(9, "The game has been played. The exchange has not paid anybody yet.", over(live(AFTER, "Seals", "Crows"), true, null), AFTER + late, null, true),
  page(10, "You saw this card an hour ago, but did not get to it. You wrote nothing down. The game begins soon.", { ...c10, state: "PASS", stateWhy: "The price is now too high." }, BEFORE + 20 * MIN, null),
];
const open = hockey(BEFORE, "Foxes", "Bears"), dear = { ...live(BEFORE, "Goats", "Lynx"), state: "PASS", stateWhy: "The price is now too high." };
/** An open card with everything opened; and the list of one evening with its two buttons. */
export const OPEN = page(11, "The game has not begun.", open, BEFORE, `${MOVED} ${FAIR}`);
export const LIST = { n: 12, now: BEFORE, view: view({ cards: [live(BEFORE, "Seals", "Crows"), hockey(BEFORE, "Otters", "Hawks", poly), nba(BEFORE, "Bulls", "Storm", { chance: 0.26, low: 0.18, high: 0.34, bid: 0.08, ask: 0.1, askSize: 5000 })], past: [dear], look: { now: new Date(BEFORE).toISOString(), when: "We look again at about 7:30 p.m. New York time, and then every half hour." } }) };
