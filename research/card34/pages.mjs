// card34 and card35: the made-up pages. MEASURE: what the browser check looks at. READ: ten pages for the reading test.
// Written before any word or mend was. Every card comes out of the site's own card maker (research/card29/days.mjs, card20/made-up.ts).
const R = process.cwd().replace(/\/$/, ""), lib = (p) => import(`${R}/src/lib/${p}.ts`);
const [{ DAYS, NOW }, { fourCards }, { ruleLine }, { KINDS }, { whenView }, { nextLook }] = await Promise.all([import("../card29/days.mjs"), lib("card20/made-up"), lib("card20/rules"), lib("card42/kinds"), lib("card42/words"), lib("card3/empty")]);
export { NOW };
const day = (n) => DAYS.find((d) => d.n === n), look = (v) => ({ ...v, look: { now: new Date(NOW).toISOString(), when: nextLook(v.ats, NOW) } });
const { weather } = fourCards(), held = { rule: "If the game ends in a tie, this market will resolve 50-50.", terms: null };
const rulesFor = (cards) => Object.fromEntries(cards.map((c) => [`${c.venue}|${c.id}`, ruleLine(c.coin ? "coin" : c.weather ? "weather" : "game", c.venue, held)]));
const on = Object.fromEntries(KINDS.map((k) => [k.id, k.id === "weather" ? null : "2027-01-01"]));
const whenKnow = whenView({ on, counts: { "winner-live": { cases: 12, days: 10, first: "2027-01-02" } } }, "2027-01-20T20:30:00Z", "2027-01-20");
const ten = day(10).view, done = { ...day(3).view.cards[0], key: "done", event: "Newts at Colts", what: "Will the Colts beat the Newts by 2 goals or more?", state: "DONE", stateWhy: "Over. On July 1, 2027 we will show how these cards did." };
const all = { ...look(ten), cards: [...ten.cards, weather], past: [...ten.past, done], easy: true, ends: true, winter: true, know: true, whenKnow, wxSoFar: { cards: 5, games: 5, over: 3 } };
/** every switch on, eight kinds of states and cards; no switch on, one card that says BET; no card at all. */
export const MEASURE = { full: { view: { ...all, rules: rulesFor([...all.cards, ...all.past]) } }, plain: { view: { ...day(9).view, past: [done] } }, none: { view: look(day(1).view) } };
const p = (n, view, o = {}) => ({ n, view, venue: undefined, heard: null, ...o }), ends = (v) => ({ ...v, ends: true, easy: true });
export const READ = [
  p(1, look(day(3).view)),
  p(2, look(day(1).view)),
  p(3, look(day(3).view), { heard: "You look on Kalshi. A share costs 60 cents there now." }),
  p(4, ends(look(day(4).view))),
  p(5, day(6).view),
  p(6, look(day(2).view), { venue: "kalshi" }),
  p(7, ends(look(day(5).view))),
  p(8, look(day(9).view)),
  p(9, { ...day(3).view, cards: [weather], wxSoFar: { cards: 5, games: 5, over: 3 } }),
  p(10, ends(look(day(7).view))),
];
