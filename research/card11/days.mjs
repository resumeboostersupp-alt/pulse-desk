// card11: ten made-up days for the reading test and the pictures. No team, price or chance here is real. Written before any word was
// changed; the same days are drawn before and after. Every card comes out of the site's own card maker.
const R = process.cwd().replace(/\/$/, ""), lib = (p) => (globalThis.CARD11_LIB ? globalThis.CARD11_LIB(p) : import(`${R}/src/lib/${p}.ts`));
const [{ cardOf }, { madeUp, madeUpLive }, { madeNba }, { nbaMaker }, { madeLine }, { lineMaker }, coin, C, E] = await Promise.all(["kpm157/card", "kpm157/made-up", "card7/made-up", "card7/cards", "card2/made-up", "card2/cards", "card1/made-up", "card1/coins", "card3/empty"].map(lib));
/** 7:12 p.m. in New York on a Thursday. */
export const NOW = Date.parse("2030-01-11T00:12:00Z");
const M = 60_000, iso = (m) => new Date(NOW + m * M).toISOString();
const got = (r) => { if (!r.card) throw new Error(JSON.stringify(r)); return r.card; };
let n = 0;
const game = (away, home) => ({ id: `MADE-${++n}`, eventKey: `${away}|${home}`, event: `${away} at ${home}` });
const both = (q) => ({ yes: q, no: q });
const hockey = (away, home, x = {}) => got(cardOf(madeUp({ ...game(away, home), what: both(`Will the ${home} beat the ${away} by 2 goals or more?`), ...x }, NOW), NOW));
const live = (away, home, x = {}) => got(cardOf(madeUpLive({ ...game(away, home), what: both(`Will the ${home} beat the ${away}?`), score: `${home} 2, ${away} 1`, ...x }, NOW), NOW));
const nba = (away, home, x = {}) => got(nbaMaker(new Set())(madeNba({ ...game(away, home), what: both(`Will the ${home} beat the ${away} by 4 points or more?`), ...x }, NOW), NOW));
const line = (away, home, x = {}, league = "NHL") => got(lineMaker(new Set(), new Set())(madeLine({ ...game(away, home), what: both(`Will the ${home} beat the ${away}?`), ...x }, league, NOW), NOW));
const coinCard = (x, last, read) => { const q = coin.madeCoin({ id: `MADE-${++n}`, past: coin.madePast(last, NOW), read: coin.madeRead({ end: Date.parse("2030-01-11T22:00:00Z"), ...read }), ...x }, NOW); return got(C.coinMaker([q])(C.coinIn(q), NOW)); };
/** A NO for little money while the coin stands on the losing side. */
const cheapNo = () => coinCard({ bid: 0.75, ask: 0.77 }, 50_250, {});
const bitcoin = () => coinCard({}, 50_600, {});
const ether = () => coinCard({ venue: "polymarket", bid: 0.45, ask: 0.47 }, 1625, { coin: "ETH", lo: 1650, source: "binance", end: Date.parse("2030-01-11T17:00:00Z") });
const pass = (c, why = "The price is now too high.") => ({ ...c, state: "PASS", stateWhy: why });
/** The words of a card that is over come from the site's own step. */
const done = async (c, day) => { const { laterState } = await lib("kpm157/card"); return laterState({ ...c, endsAt: iso(-30) }, NOW, null, day, false, null); };
/** A coin bet that ended today at noon. */
const endedToday = (c) => ({ ...c, what: c.what.replace("Friday, January 11", "Thursday, January 10") });
const bet = (c) => ({ ...c, state: "BET" });
const withBuy = (c) => ({ ...c, boardBuy: true });
const at = iso(-12), why = (checked, none, noun) => E.lookedWords({ at, checked, cards: 0, none }, noun, NOW);
// The page itself says which word stands for the coins; before the change it was "coin".
const COINS = globalThis.CARD11_COINS ?? "coin";
const none = [why(4, { tooDear: 4 }, "hockey"), why(182, { oldPrice: 93, hours: 46, extreme: 20, tooDear: 14, noPrice: 9 }, COINS)].join(" ");
const view = (cards, past = [], w = none) => ({ at, cards, past, why: w, when: `${E.nextLook([at], NOW)} The next hockey game starts Friday, Jan 11, 7:00 PM, New York time.`, soFar: { cards: 3, games: 2, over: 1 }, coinsSoFar: { cards: 4, games: 4, over: 2 }, nbaSoFar: { cards: 1, games: 1, over: 0 }, linesSoFar: { cards: 2, games: 2, over: 1 } });
const board = (what, side, price) => `FURTHER DOWN THE SAME PAGE, in the list of all Kalshi bets, stands this row:\n${what}: BUY ${side}, ${price}¢`;

export const DAYS = [
  { n: 1, view: view([]) },
  { n: 2, venue: "kalshi", view: view([hockey("Otters", "Hawks", { venue: "polymarket", pick: { yes: '"Hawks"', no: '"Otters"' } }), ether()]) },
  { n: 3, view: view([], [pass(bitcoin(), "Bitcoin has moved too far since we looked."), await done(hockey("Moose", "Rams"), "2032-07-01")], why(8, { tooDear: 5, thin: 3 }, "hockey")) },
  { n: 4, view: view([hockey("Foxes", "Bears")]) },
  { n: 5, view: view([withBuy(cheapNo())]), board: board("Bitcoin above $51,000 at 5 p.m., January 11", "YES", 22) },
  { n: 6, view: view([bet(nba("Wolves", "Kings"))]) },
  { n: 7, view: view([hockey("Otters", "Hawks"), nba("Wolves", "Kings"), ether()]) },
  { n: 8, view: view([live("Seals", "Crows"), bitcoin(), line("Goats", "Lynx")], [pass(hockey("Moose", "Rams"))]) },
  { n: 9, view: view([withBuy(hockey("Foxes", "Bears")), bet(nba("Wolves", "Kings")), bitcoin()], [await done(endedToday(ether()), "2033-01-08")]), board: board("Foxes at Bears: Bears win the game", "YES", 61) },
  { n: 10, view: view([hockey("Foxes", "Bears"), hockey("Otters", "Hawks", { venue: "polymarket", pick: { yes: '"Hawks"', no: '"Otters"' }, startsAt: iso(95), endsAt: iso(305) }), live("Seals", "Crows"), nba("Wolves", "Kings"), nba("Bulls", "Storm", { chance: 0.26, low: 0.18, high: 0.34, bid: 0.08, ask: 0.1, askSize: 5000, startsAt: iso(240), endsAt: iso(420) }), bitcoin(), ether(), line("Goats", "Lynx")], [pass(hockey("Moose", "Rams"))]) },
];
