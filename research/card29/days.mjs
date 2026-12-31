// card29: ten made-up evenings for the reading test, the count of words and the pictures. No team, price or chance here is real.
// Written before any word of the list was. Every card comes out of the site's own card maker.
const R = process.cwd().replace(/\/$/, ""), lib = (p) => import(`${R}/src/lib/${p}.ts`);
const [{ cardOf }, { madeUp, madeUpLive }, { madeNba }, { nbaMaker }, coin, C, E] = await Promise.all(["kpm157/card", "kpm157/made-up", "card7/made-up", "card7/cards", "card1/made-up", "card1/coins", "card3/empty"].map(lib));
/** 7:12 p.m. in New York on a Thursday. */
export const NOW = Date.parse("2030-01-11T00:12:00Z");
const iso = (m) => new Date(NOW + m * 60_000).toISOString();
const got = (r) => { if (!r.card) throw new Error(JSON.stringify(r)); return r.card; };
let n = 0;
const game = (away, home) => ({ id: `LOOK-${++n}`, eventKey: `${away}|${home}`, event: `${away} at ${home}` });
const both = (q) => ({ yes: q, no: q });
const hockey = (away, home, x = {}) => got(cardOf(madeUp({ ...game(away, home), what: both(`Will the ${home} beat the ${away} by 2 goals or more?`), ...x }, NOW), NOW));
const live = (away, home, x = {}) => got(cardOf(madeUpLive({ ...game(away, home), what: both(`Will the ${home} beat the ${away}?`), score: `${home} 2, ${away} 1`, ...x }, NOW), NOW));
const nba = (away, home, x = {}) => got(nbaMaker(new Set())(madeNba({ ...game(away, home), what: both(`Will the ${home} beat the ${away} by 4 points or more?`), ...x }, NOW), NOW));
const coinCard = (x, last, read) => { const q = coin.madeCoin({ id: `LOOK-${++n}`, past: coin.madePast(last, NOW), read: coin.madeRead({ end: Date.parse("2030-01-11T22:00:00Z"), ...read }), ...x }, NOW); return got(C.coinMaker([q])(C.coinIn(q), NOW)); };
const bitcoin = () => coinCard({}, 50_600, {});
const ether = () => coinCard({ venue: "polymarket", bid: 0.45, ask: 0.47 }, 1625, { coin: "ETH", lo: 1650, source: "binance", end: Date.parse("2030-01-11T17:00:00Z") });
/** A card as it stands after its price went past its limit, or after nobody could read its price again. */
const tooDear = (c) => ({ ...c, state: "PASS", stateWhy: "The price is now too high." });
const oldPrice = (c) => ({ ...c, state: "PASS", stateWhy: "The price we hold is too old." });
const bet = (c) => ({ ...c, state: "BET" });
const polymarket = (home, away) => ({ venue: "polymarket", pick: { yes: `"${home}"`, no: `"${away}"` } });
const at = iso(-12), why = [E.lookedWords({ at, checked: 4, cards: 0, none: { tooDear: 4 } }, "hockey", NOW), E.lookedWords({ at, checked: 182, cards: 0, none: { oldPrice: 93, hours: 46, extreme: 20, tooDear: 14, noPrice: 9 } }, "Bitcoin and Ether", NOW)].join(" ");
const view = (cards, past = []) => ({ at, cards, past, why, when: `${E.nextLook([at], NOW)} The next hockey game starts Friday, Jan 11, 7:00 PM, New York time.`, ats: [at], soFar: { cards: 3, games: 2, over: 1 }, coinsSoFar: { cards: 4, games: 4, over: 2 }, nbaSoFar: { cards: 1, games: 1, over: 0 } });
export const DAYS = [
  { n: 1, view: view([]) },
  { n: 2, venue: "kalshi", view: view([hockey("Otters", "Hawks", polymarket("Hawks", "Otters"))]) },
  { n: 3, view: view([hockey("Foxes", "Bears")]) },
  { n: 4, view: view([bitcoin(), hockey("Foxes", "Bears"), live("Seals", "Crows")]) },
  { n: 5, view: view([hockey("Foxes", "Bears"), bitcoin()], [tooDear(live("Moose", "Rams")), oldPrice(nba("Bulls", "Storm"))]) },
  { n: 6, view: view([bitcoin(), ether()]) },
  { n: 7, view: view([], [tooDear(hockey("Moose", "Rams"))]) },
  { n: 8, view: view([hockey("Otters", "Hawks", polymarket("Hawks", "Otters")), live("Seals", "Crows", { endsAt: iso(22) })]) },
  { n: 9, view: view([hockey("Foxes", "Bears", { endsAt: iso(150) }), bet(nba("Wolves", "Kings")), ether()]) },
  { n: 10, view: view([hockey("Foxes", "Bears"), hockey("Otters", "Hawks", { ...polymarket("Hawks", "Otters"), startsAt: iso(95), endsAt: iso(305) }), live("Seals", "Crows"), nba("Wolves", "Kings"), nba("Bulls", "Storm", { chance: 0.26, low: 0.18, high: 0.34, bid: 0.08, ask: 0.1, askSize: 5000, startsAt: iso(240), endsAt: iso(420) }), bitcoin(), ether(), hockey("Goats", "Lynx", { startsAt: iso(25), endsAt: iso(195) })], [tooDear(hockey("Moose", "Rams"))]) },
];
