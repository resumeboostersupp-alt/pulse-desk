// card47: cards made by the site's own code from made-up stored rows, for every kind that can show, near every limit, beside what the
// second program (second.mjs, written by another hand from spec.md and cases.json alone) says of the same rows. No game, price or end is real.
//   node research/card47/trace.mjs <folder>            writes cases.json (the rows) and ours.json (what the site says)
//   node research/card47/trace.mjs <folder> compare    sets ours.json beside second.json
//   node research/card47/plant.mjs <folder>            puts a fault in the site's code, one at a time, and shows that each is found
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const R = process.cwd(), out = process.argv[2], lib = (p) => import(`${R}/src/lib/${p}.ts`);
mkdirSync(out, { recursive: true });
const [{ questionsOf }, { chooseCards, cardOf, feeOf, limitOf, pays }, { closedCard, moreOf }, { FITS }, { beforeChances, scoreChances }, { askOf }, { namedEvent }, { askNba }, { chance: nbaChance }, { nbaIn, nbaMaker }, { readCoin, isRead }, { coinIn, coinMaker, COIN_FULL, rangeAt }, { FITTED }, { rowOf }, { RULE }] =
  await Promise.all(["kpm157/questions", "kpm157/card", "kpm157/words", "algo29/fit", "algo29/score-chance", "algo29/state", "kpm185/spreads", "card7/bets", "card7/nba", "card7/cards", "kpm158/question", "card1/coins", "kpm158/fitted", "card29/list", "kpm157/kinds"].map(lib));
const MIN = 60_000, iso = (t) => new Date(t).toISOString(), r2 = (x) => Math.round(x * 100) / 100;

// ---------------------------------------------------------------- the made-up games. Two of them begin on New Year's Eve; one ends after midnight.
const T = (abbrev, place, common) => ({ abbrev, place, common });
const TEAMS = { FOX: T("FOX", "Foxton", "Foxes"), BRS: T("BRS", "Bearville", "Bears"), OTR: T("OTR", "Otterbay", "Otters"), HWK: T("HWK", "Hawkley", "Hawks"), LYN: T("LYN", "Lynxford", "Lynx"), GOA: T("GOA", "Goatham", "Goats") };
const NHL = {
  A: { away: "FOX", home: "BRS", day: "2029-12-31", start: "2030-01-01T00:30:00Z", before: { home: 3.4, away: 2.6 } },
  B: { away: "HWK", home: "OTR", day: "2029-12-31", start: "2030-01-01T03:30:00Z", before: { home: 2.9, away: 3.1 } },
  C: { away: "GOA", home: "LYN", day: "2030-03-09", start: "2030-03-10T03:00:00Z", before: { home: 3.0, away: 3.3 } }, // the night the clocks go forward
};
const NBA = {
  N: { away: "BOS", home: "CHI", day: "2029-12-31", start: "2030-01-01T01:00:00Z", names: ["Celtics", "Bulls"], margin: 4.5, total: 221.3 },
  M: { away: "DEN", home: "PHX", day: "2030-01-01", start: "2030-01-02T02:30:00Z", names: ["Nuggets", "Suns"], margin: -2.2, total: 232.1 },
};
const SD = { margin: 14.4, total: 18.2 }, MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const tick = (d) => d.slice(2, 4) + MON[Number(d.slice(5, 7)) - 1] + d.slice(8, 10), two = (x) => x.toLowerCase();

/** [league, game, exchange, what is asked, which side the price should be good for, minutes from the start, where the price stands, more] */
const PLAN = [
  // hockey before the start
  ["NHL", "A", "kalshi", { spread: "home", line: 1.5 }, "yes", -60, "limit"], ["NHL", "A", "kalshi", { spread: "home", line: 1.5 }, "no", -60, "limit"],
  ["NHL", "B", "kalshi", { spread: "away", line: 1.5 }, "yes", -11, "limit"], ["NHL", "B", "kalshi", { spread: "away", line: 2.5 }, "no", -300, "cheap"],
  ["NHL", "A", "kalshi", { spread: "home", line: 2.5 }, "yes", -90, "under20"], ["NHL", "C", "kalshi", { spread: "home", line: 2.5 }, "no", -45, "limit"],
  ["NHL", "C", "polymarket", { spread: "home", line: 1.5, first: "home" }, "yes", -120, "half"], ["NHL", "C", "polymarket", { spread: "home", line: 1.5, first: "away" }, "yes", -120, "limit"],
  ["NHL", "B", "polymarket", { spread: "away", line: 1.5, first: "home" }, "no", -30, "limit"], ["NHL", "B", "polymarket", { spread: "home", line: 1.5, first: "home" }, "no", -30, "half"],
  // hockey during the game: the minutes are since the start
  ["NHL", "A", "kalshi", { winner: "home" }, "yes", 95, "limit", { h: 2, a: 1, period: 2, left: 300 }], ["NHL", "A", "kalshi", { winner: "home" }, "no", 95, "limit", { h: 2, a: 1, period: 2, left: 300 }],
  ["NHL", "B", "polymarket", { winner: "away" }, "yes", 40, "limit", { h: 1, a: 0, period: 1, left: 100 }], ["NHL", "B", "polymarket", { winner: "away" }, "no", 40, "cheap", { h: 1, a: 1, period: 2, left: 1200 }],
  ["NHL", "C", "kalshi", { total: 5.5 }, "yes", 80, "limit", { h: 2, a: 2, period: 2, left: 30 }], ["NHL", "C", "kalshi", { total: 6.5 }, "no", 80, "limit", { h: 2, a: 2, period: 2, left: 30 }],
  ["NHL", "B", "polymarket", { total: 4.5 }, "no", 120, "half", { h: 1, a: 2, period: 3, left: 900 }], ["NHL", "B", "polymarket", { total: 6.5 }, "yes", 120, "under20", { h: 2, a: 3, period: 3, left: 1100 }],
  // basketball with made-up results
  ["NBA", "N", "kalshi", { winner: "home" }, "yes", -1440, "limit"], ["NBA", "N", "kalshi", { winner: "away" }, "no", -11, "cheap"], ["NBA", "N", "kalshi", { spread: "home", line: 6.5 }, "no", -180, "limit"],
  ["NBA", "M", "polymarket", { spread: "away", line: 3.5, first: "home" }, "yes", -200, "limit"], ["NBA", "M", "polymarket", { spread: "away", line: 3.5, first: "away" }, "yes", -200, "half"], ["NBA", "M", "polymarket", { total: 231.5 }, "no", -200, "limit"],
  ["NBA", "M", "kalshi", { total: 245.5 }, "yes", -200, "under20"],
  // coins
  ["COIN", "BTC", "kalshi", { lo: 49999.99 }, "yes", null, "cheap", { last: 50600, hours: 21 }], ["COIN", "BTC", "kalshi", { lo: 51999.99 }, "no", null, "cheap", { last: 50600, hours: 8.1 }],
  ["COIN", "ETH", "polymarket", { lo: 3000 }, "yes", null, "cheapHalf", { last: 3030, hours: 17 }], ["COIN", "ETH", "polymarket", { lo: 3000, hi: 3100 }, "no", null, "cheap", { last: 3060, hours: 23.9 }], ["COIN", "BTC", "kalshi", { lo: 50000, hi: 50499.99 }, "yes", null, "under20", { last: 50240, hours: 12 }],
  ["COIN", "BTC", "kalshi", { lo: 49999.99 }, "yes", null, "cheap", { last: 50600, hours: 13.5 }], // ends at midnight, as the year turns
];
/** Rows just outside a limit: each must give no card. `bad` says what is moved by the smallest step. */
const OUT = [
  ["NHL", "A", "kalshi", { spread: "home", line: 1.5 }, "yes", -60, "over"], ["NHL", "A", "kalshi", { spread: "home", line: 1.5 }, "yes", -60, "limit", null, "age"], ["NHL", "A", "kalshi", { spread: "home", line: 1.5 }, "yes", -60, "limit", null, "size"],
  ["NHL", "A", "kalshi", { spread: "home", line: 1.5 }, "yes", -60, "limit", null, "wide"], ["NHL", "A", "kalshi", { spread: "home", line: 1.5 }, "yes", -10, "limit"], ["NHL", "B", "polymarket", { spread: "home", line: 1.5, first: "home" }, "no", -30, "over"],
  ["NHL", "A", "kalshi", { winner: "home" }, "yes", 95, "limit", { h: 2, a: 1, period: 2, left: 300 }, "age"], ["NHL", "A", "kalshi", { winner: "home" }, "yes", 95, "limit", { h: 2, a: 1, period: 2, left: 300 }, "score"], ["NHL", "A", "kalshi", { winner: "home" }, "yes", 95, "limit", { h: 2, a: 1, period: 2, left: 300 }, "apart"],
  ["NBA", "N", "kalshi", { winner: "home" }, "yes", -1441, "limit"], ["COIN", "BTC", "kalshi", { lo: 49999.99 }, "yes", null, "cheap", { last: 50600, hours: 7.9 }], ["COIN", "BTC", "kalshi", { lo: 49999.99 }, "yes", null, "cheap", { last: 50600, hours: 21 }, "age"],
];
const past = (last, at) => ({ at, hourly: Array.from({ length: 721 }, (_, k) => Math.log(k ? last * (1 + 0.004 * Math.sin(k * 1.7) + 0.002 * Math.cos(k * 0.61)) : last)) });

function row(p, i) {
  const [league, key, venue, ask, want, rel, where, more, bad] = p, rate = venue === "kalshi" ? null : i % 2 ? 0.03 : 0.05;
  const c = { n: i + 1, league, exchange: venue, listing: {}, feeRate: rate };
  let now, yesLow, yesHigh;
  if (league === "COIN") {
    now = Date.parse("2029-12-31T12:00:00Z") + i * 7 * MIN;
    let end = now + more.hours * 60 * MIN;
    end = Math.round(end / (60 * MIN)) * 60 * MIN; now = end - more.hours * 60 * MIN;
    const et = new Date(end).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }), d = new Date(end).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }), h = et.replace(":00", "").replace(" ", " "), name = key === "BTC" ? "Bitcoin" : "Ethereum", n2 = (x) => x.toLocaleString("en-US");
    if (venue === "kalshi") { const idx = key === "BTC" ? "Bitcoin Real-Time Index (BRTI)" : "Ethereum Real-Time Index (ERTI)", says = ask.hi != null ? `between ${ask.lo.toFixed(2)}-${ask.hi.toFixed(2)}` : `above ${ask.lo}`;
      c.listing = { id: `KX${key}-${i}`, event: `${key} price on ${d} at ${h} EST?`, outcome: ask.hi != null ? `$${n2(ask.lo)} to ${n2(ask.hi)}` : `$${n2(Math.round(ask.lo + 0.01))} or above`, rule: `If the simple average of the sixty seconds of CF Benchmarks' ${idx} before ${h} EST is ${says} at ${h} EST on ${d}, then the market resolves to Yes.` }; }
    else { // Polymarket's daily question ends at noon.
      end = Date.parse("2030-01-01T17:00:00Z"); now = end - more.hours * 60 * MIN;
      const rest = ask.hi != null ? "This market will resolve according to the final \"Close\" price of the Binance 1 minute candle for " : "This market will resolve to \"Yes\" if the Binance 1 minute candle for ";
      c.listing = { id: `P${i}`, event: ask.hi != null ? `${name} price on January 1?` : `${name} above ___ on January 1?`, outcome: ask.hi != null ? `${n2(ask.lo)}-${n2(ask.hi)}` : n2(ask.lo), rule: ask.hi != null ? `${rest}${key}/USDT closing at 12:00 in the ET timezone (noon) on the date specified in the title.` : `${rest}${key}/USDT closing at 12:00 in the ET timezone (noon) on the date specified in the title has a final "Close" price higher than the price specified in the title.` }; }
    c.closes = iso(end);
    const at = now - 3 * MIN;
    c.coin = { lastPrice: more.last, priceReadAt: iso(at) };
    const q = { venue, event: c.listing.event, outcome: c.listing.outcome, closes: c.closes, rule: c.listing.rule }, read = readCoin(q);
    if (!isRead(read)) throw new Error(`coin row ${i + 1}: ${JSON.stringify(read)} ${JSON.stringify(q)}`);
    c.read = read; c.past = past(more.last, at);
    const g = rangeAt(read, c.past); [yesLow, yesHigh] = [g.low, g.high];
  } else {
    const g = (league === "NHL" ? NHL : NBA)[key], [an, hn] = league === "NHL" ? [TEAMS[g.away].common, TEAMS[g.home].common] : g.names, lg = two(league), start = Date.parse(g.start);
    now = start + rel * MIN;
    c.game = { away: an, home: hn, newYorkDay: g.day, start: iso(start) };
    const unit = league === "NHL" ? "goals" : "points", pair = `${g.away}${g.home}`, place = (s) => (league === "NHL" ? TEAMS[g[s]].place : s === "home" ? hn : an), nm = (s) => (s === "home" ? hn : an);
    if (venue === "kalshi") {
      const t = `KX${league}`, d = tick(g.day);
      c.listing = ask.winner ? { id: `${t}GAME-${d}${pair}-${g[ask.winner]}`, event: `${place("away")} at ${place("home")} Winner?`, outcome: place(ask.winner) }
        : ask.total ? { id: `${t}TOTAL-${d}${pair}-${Math.ceil(ask.total)}`, event: `${place("away")} at ${place("home")}: Total`, outcome: `Over ${ask.total} ${unit} scored` }
          : { id: `${t}SPREAD-${d}${pair}-${g[ask.spread]}${Math.ceil(ask.line)}`, event: `${place("away")} at ${place("home")}: Spread`, outcome: `${place(ask.spread)} wins by over ${ask.line} ${unit}` };
      c.listing.url = "";
    } else {
      const url = `https://polymarket.com/event/${lg}-${two(g.away)}-${two(g.home)}-${g.day}`, title = `${an} vs. ${hn}`;
      if (ask.winner) c.listing = { id: `P${i}`, event: title, outcome: nm(ask.winner), otherSide: nm(ask.winner === "home" ? "away" : "home"), url };
      else if (ask.total) c.listing = { id: `P${i}`, event: `${title}: O/U ${ask.total}`, outcome: "Over", otherSide: "Under", url };
      else c.listing = { id: `P${i}`, event: `${title}: Spread -${ask.line}`, outcome: nm(ask.first), otherSide: nm(ask.first === "home" ? "away" : "home"), url, rule: `This market refers to the ${league} game between ${an} and ${hn}. This market will resolve to "${nm(ask.spread)}" if the ${nm(ask.spread)} win the game by ${ask.line + 0.5} or more ${unit}.` };
    }
    c.before = league === "NHL" ? { expectedGoals: g.before } : { expectedMarginHome: g.margin, expectedTotal: g.total, sdMargin: SD.margin, sdTotal: SD.total };
    if (more) c.score = { home: more.h, away: more.a, period: more.period, secondsLeft: more.left };
  }
  c.now = iso(now);
  const live = league === "NHL" && more, age = league === "COIN" ? (bad === "age" ? 15.1 : 5) : live ? (bad === "age" ? 20.1 : bad === "apart" ? 17 : 11) : bad === "age" ? 45.1 : 44.9;
  c.priceReadAt = iso(now - age * MIN);
  if (live) c.scoreReadAt = iso(now - (bad === "score" ? 10.1 : bad === "apart" ? 1 : 9.9) * MIN);
  c.chanceMadeAt = live ? c.scoreReadAt : league === "COIN" ? c.coin.priceReadAt : iso(now - 2 * MIN);
  // The chance by the site's own sums, so that the price can be put at a limit.
  if (league !== "COIN") { const q = questionOfRow({ ...c, bid: 0.5, ask: 0.5, bidSize: 1e6, askSize: 1e6 }); if (!q) throw new Error(`row ${i + 1} was not read: ${JSON.stringify(c.listing)}`); [yesLow, yesHigh] = [q.low, q.high]; }
  const near = want === "yes" ? yesLow : 1 - yesHigh, lim = limitOf(near, venue, rate);
  const price = where === "limit" ? lim : where === "half" ? r2(lim) - 0.005 : where === "cheapHalf" ? r2(lim - 0.06) - 0.005 : where === "over" ? r2(lim + 0.01) : where === "under20" ? Math.min(0.2, lim) : r2(Math.max(0.02, lim - 0.07)), wide = bad === "wide" ? 0.11 : 0.1, P = Math.round(price * 1e4) / 1e4, size = Math.ceil(25 / P) - (bad === "size" ? 1 : 0);
  if (want === "yes") Object.assign(c, { ask: P, bid: Math.max(0.01, Math.round((P - wide) * 1e4) / 1e4), askSize: size, bidSize: 7 }); else { const b = Math.round((1 - P) * 1e4) / 1e4; Object.assign(c, { bid: b, ask: Math.min(0.99, Math.round((b + wide) * 1e4) / 1e4), bidSize: size, askSize: 7 }); }
  return c;
}
/** A made-up row by the way the site takes: stored row -> which game and question -> our chance -> the card maker's question. */
function questionOfRow(c) {
  const { listing: l } = c, at = Date.parse(c.now);
  if (c.league === "NHL") {
    const k = Object.values(NHL).find((g) => iso(Date.parse(g.start)) === c.game.start), g = { league: "NHL", day: k.day, home: k.home, away: k.away, startsAt: c.game.start, homeNames: TEAMS[k.home], awayNames: TEAMS[k.away] };
    const row = { venue: c.exchange, id: l.id, eventId: "", event: l.event, outcome: l.outcome, otherName: l.otherSide ?? "", url: l.url, bid: c.bid, ask: c.ask, bidSize: c.bidSize, askSize: c.askSize, feeRate: c.feeRate, seenAt: c.priceReadAt }, named = l.rule ? namedEvent({ event: l.event, outcome: l.outcome, other: l.otherSide }, { rule: l.rule }) : null, byRule = new Map(named?.event ? [[`${c.exchange}|${l.id}`, named.event]] : []);
    const a = askOf({ ...row, event: named?.event ?? row.event, other: l.otherSide }, [g]);
    if (!a) return null;
    const live = !!c.score, fit = FITS.NHL, p = live ? scoreChances("NHL", fit.score, c.before.expectedGoals, { played: (c.score.period - 1) * 20 + 20 - c.score.secondsLeft / 60, home: c.score.home, away: c.score.away }, [a.ask])[0] : beforeChances("NHL", fit.score, c.before.expectedGoals, [a.ask])[0];
    const kept = { at: c.chanceMadeAt, games: [{ g, pre: !live, home: c.score?.home ?? null, away: c.score?.away ?? null, homeName: c.game.home, awayName: c.game.away, clock: live ? `period ${c.score.period}` : "", scoreAt: c.scoreReadAt ?? null, why: null, passed: live ? fit.passed : fit.passedBefore }], lines: { [`${c.exchange}|${l.id}`]: [0, a.ask.kind, Math.round(p * 1e4) / 1e4] } };
    return questionsOf([row], kept, byRule).list[0] ?? null;
  }
  const k = Object.values(NBA).find((g) => iso(Date.parse(g.start)) === c.game.start), g = { id: "g", day: k.day, start: Date.parse(k.start), home: k.home, away: k.away }, named = l.rule ? namedEvent({ event: l.event, outcome: l.outcome, other: l.otherSide }, { rule: l.rule }) : null;
  const a = askNba({ venue: c.exchange, id: l.id, event: named?.event ?? l.event, outcome: l.outcome, other: l.otherSide ?? null, url: l.url }, [g]);
  if (!a) return null;
  const seen = { margin: k.margin, total: k.total, sdMargin: SD.margin, sdTotal: SD.total, L: 225, games: 20 };
  return nbaIn({ bet: { venue: c.exchange, id: l.id, bid: c.bid, ask: c.ask, bidSize: c.bidSize, askSize: c.askSize, feeRate: c.feeRate, seenAt: c.priceReadAt, event: l.event, outcome: l.outcome, other: l.otherSide ?? null, url: l.url }, g, ask: a.ask, seen, p: nbaChance(seen, a.ask), share: 0.5 }, Date.parse(c.chanceMadeAt));
}
function siteSays(c) {
  const now = Date.parse(c.now);
  let q, make = cardOf, full;
  if (c.league === "COIN") { const a = { venue: c.exchange, id: c.listing.id, read: c.read, past: c.past, bid: c.bid, ask: c.ask, bidSize: c.bidSize, askSize: c.askSize, feeRate: c.feeRate, seenAt: c.priceReadAt }; q = coinIn(a); make = coinMaker([a]); full = COIN_FULL; }
  else { q = questionOfRow(c); if (c.league === "NBA") make = nbaMaker(new Set()); }
  const { cards, none } = full ? chooseCards([q], [], now, make, full) : chooseCards([q], [], now, make), d = cards[0];
  if (!d) return { n: c.n, card: false, why: Object.values(none).flatMap((o) => Object.keys(o))[0], chanceOfYes: q.chance };
  const w = closedCard(d), more = moreOf(d, now, null), list = rowOf(d, now);
  return { n: c.n, card: true, ...(process.env.CARD47_FULL ? { full: d } : {}), side: d.side, chanceOfYes: q.chance, near: d.near, price: d.price, limit: d.limit, longShot: d.part.endsWith("long-shot"), bigPayout: pays(d) >= 3 - 1e-9, shares: d.practice.shares, cost: d.practice.cost, win: d.practice.win, endsAt: d.endsAt, goodUntil: d.goodUntil, coinFrom: d.coin?.from ?? null, coinTo: d.coin?.to ?? null, state: d.state, closed: w, row: list, more: Object.fromEntries(more.map((m) => [m.label, m.text])) };
}

/** What a reader takes from the card's own sentence: does a pick with this end come true? Reads words only. */
export function readerSays(what, e) {
  const m = /^(Will .+\?) Pick (.+) on (Kalshi|Polymarket)\.$/.exec(what), q = m[1], pick = m[2], of = (t) => (t === e.home ? e.h - e.a : t === e.away ? e.a - e.h : NaN);
  let x, yes;
  if ((x = /^Will the (.+) and the (.+) score (\d+) \w+ or (more|fewer) in all\?$/.exec(q))) yes = x[4] === "more" ? e.h + e.a >= Number(x[3]) : e.h + e.a <= Number(x[3]);
  else if ((x = /^Will the (.+) beat the (.+) by (\d+) \w+ or more\?$/.exec(q))) yes = of(x[1]) >= Number(x[3]);
  else if ((x = /^Will the (.+) win, or lose by no more than (\d+) \w+\?$/.exec(q))) yes = of(x[1]) >= -Number(x[2]);
  else if ((x = /^Will the (.+) beat the (.+)\?$/.exec(q))) yes = of(x[1]) > 0;
  else if ((x = /^Will (Bitcoin|Ether) be between \$([\d,.]+) and \$([\d,.]+) at/.exec(q))) yes = e.p >= num(x[2]) && e.p <= num(x[3]);
  else if ((x = /^Will (Bitcoin|Ether) be \$([\d,.]+) or more at/.exec(q))) yes = e.p >= num(x[2]);
  else if ((x = /^Will (Bitcoin|Ether) be above \$([\d,.]+) at/.exec(q))) yes = e.p > num(x[2]);
  else throw new Error(`not understood: ${q}`);
  // A named side is picked because what the sentence says of it is to come true; a plain NO turns the sentence round.
  return pick === "NO" ? !yes : yes;
}
const num = (s) => Number(s.replace(/,/g, ""));
export const ENDS = { NHL: Array.from({ length: 81 }, (_, i) => ({ h: Math.floor(i / 9), a: i % 9 })).filter((e) => e.h !== e.a), NBA: Array.from({ length: 1600 }, (_, i) => ({ h: 90 + Math.floor(i / 40), a: 90 + (i % 40) })).filter((e) => e.h !== e.a), COIN: Array.from({ length: 400 }, (_, i) => ({ k: 0.9 + i * 0.0005 })) };

if (process.argv[3] === "again") {
  // The same rows once more: what the site says of them now (plant.mjs puts a fault in its code first).
  const cases = JSON.parse(readFileSync(`${out}/cases.json`, "utf8")).rows.map((c) => (c.coin ? { ...c, past: past(c.coin.lastPrice, Date.parse(c.coin.priceReadAt)), read: readCoin({ venue: c.exchange, event: c.listing.event, outcome: c.listing.outcome, closes: c.closes, rule: c.listing.rule }) } : c));
  writeFileSync(`${out}/${process.argv[4]}.json`, JSON.stringify(cases.map(siteSays)));
} else if (process.argv[3] !== "compare") {
  const cases = [...PLAN, ...OUT].map(row);
  writeFileSync(`${out}/ours.json`, JSON.stringify(cases.map(siteSays), null, 1));
  const f = FITS.NHL.score;
  writeFileSync(`${out}/cases.json`, JSON.stringify({ tables: { hockey: { avg: f.avg, g: f.g, s: f.s, minutes: f.minutes, all: f.all, r: f.r, stretch: f.stretch, overtimeHomeWins: f.extra[0].share, overtimeAwayWins: f.extra[1].share }, coins: { week: FITTED.week, har: FITTED.har[1], df: FITTED.ends[1][0], scale: FITTED.ends[1][1] } }, rows: cases.map(({ past: _p, read: _r, ...c }) => c) }, null, 1));
  const s = JSON.parse(readFileSync(`${out}/ours.json`, "utf8"));
  console.log(`${s.slice(0, PLAN.length).filter((x) => x.card).length} of ${PLAN.length} rows gave a card; ${s.slice(PLAN.length).filter((x) => x.card).length} of ${OUT.length} rows outside a limit did`);
  for (const x of s) console.log(x.n, x.card ? `${x.closed.what} | ${x.closed.pay} | ${x.closed.amount.slice(0, 110)}` : `no card: ${x.why}`);
} else {
  const { compare } = await import("./compare.mjs");
  const cases = JSON.parse(readFileSync(`${out}/cases.json`, "utf8")).rows, ours = JSON.parse(readFileSync(`${out}/${process.argv[4] ?? "ours"}.json`, "utf8")), second = JSON.parse(readFileSync(`${out}/second.json`, "utf8"));
  const bad = compare(cases, ours, second, { readerSays, ENDS });
  console.log(bad.length ? bad.join("\n") : "no difference", `\n${ours.filter((x) => x.card).length} cards, ${ours.filter((x) => !x.card).length} rows without one`);
}
