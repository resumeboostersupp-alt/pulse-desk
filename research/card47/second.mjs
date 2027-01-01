// Second, independent program for the bet card, written from spec.md alone.
// Usage: node second.mjs <folder>   (reads cases.json, writes second.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const EPS = 1e-9;
const MIN = 60000, HOUR = 3600000;
const ms = (t) => Date.parse(t);
const roundTo = (x, d) => { const f = 10 ** d; return Math.round(x * f + (x < 0 ? -EPS : EPS)) / f; };
const ceilTo = (x, d) => { const f = 10 ** d; return Math.ceil(x * f - 1e-7) / f; };
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const money = (s) => Number(s.replace(/[$,]/g, ''));

// ---------- curves ----------
function normalCdf(x) {
  if (x < -8) return 0;
  if (x > 8) return 1;
  let term = x, sum = x;
  for (let k = 1; k < 400; k++) { term *= (x * x) / (2 * k + 1); sum += term; if (Math.abs(term) < 1e-17) break; }
  return 0.5 + sum * Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
}
// Student's t for whole degrees of freedom (finite trigonometric sums)
function studentCdf(t, df) {
  const th = Math.atan(t / Math.sqrt(df)), c2 = Math.cos(th) ** 2;
  let a;
  if (df % 2 === 1) {
    let sum = 0, term = 1;
    for (let j = 1; j <= (df - 1) / 2; j++) { if (j > 1) term *= ((2 * j - 2) / (2 * j - 1)) * c2; sum += term; }
    a = (2 / Math.PI) * (th + Math.sin(th) * Math.cos(th) * sum);
  } else {
    let sum = 0, term = 1;
    for (let j = 1; j <= df / 2; j++) { if (j > 1) term *= ((2 * j - 3) / (2 * j - 2)) * c2; sum += term; }
    a = Math.sin(th) * sum;
  }
  return 0.5 + a / 2;
}

// ---------- reading a game listing ----------
// Gives { kind, pays(home, away), test } for the listing's own (yes) side.
function readGame(row) {
  const { listing: l, game: g } = row;
  const flip = (b) => ({ ...b, yes: !b.yes });
  if (row.exchange === 'kalshi') {
    const total = /^Over (\d+(?:\.\d+)?) (?:goals|points) scored$/.exec(l.outcome);
    if (total) return { kind: 'total', line: Number(total[1]), yes: true };
    const spread = /^(.+) wins by over (\d+(?:\.\d+)?) (?:goals|points)$/.exec(l.outcome);
    const name = spread ? spread[1] : l.outcome;
    // by the event's words: "<away> at <home>"
    const ev = /^(.+?) at (.+?)(?:: Spread| Winner\?)$/.exec(l.event);
    if (!ev) throw new Error(`row ${row.n}: event not understood`);
    const byName = name === ev[1] ? 'away' : name === ev[2] ? 'home' : null;
    // by the id: away team, home team, then the side asked about
    const parts = l.id.split('-');
    const code = parts[2].replace(/\d+$/, '');
    const teams = parts[1].replace(/^\d{2}[A-Z]{3}\d{2}/, '');
    const byId = teams.endsWith(code) ? 'home' : teams.startsWith(code) ? 'away' : null;
    if (!byName || byName !== byId) throw new Error(`row ${row.n}: side unclear`);
    return spread ? { kind: 'spread', team: byName, line: Number(spread[2]), yes: true }
                  : { kind: 'winner', team: byName, line: 0, yes: true };
  }
  const ou = /: O\/U (\d+(?:\.\d+)?)$/.exec(l.event);
  if (ou) {
    const b = { kind: 'total', line: Number(ou[1]), yes: true };
    if (l.outcome === 'Over') return b;
    if (l.outcome === 'Under') return flip(b);
    throw new Error(`row ${row.n}: over or under?`);
  }
  const sideOf = (name) => { if (name === g.home) return 'home'; if (name === g.away) return 'away'; throw new Error(`row ${row.n}: team ${name}?`); };
  if (/: Spread/.test(l.event)) {
    const r = /resolve to "(.+?)" if the (.+?) win the game by (\d+) or more/.exec(l.rule);
    if (!r || r[1] !== r[2]) throw new Error(`row ${row.n}: rule not understood`);
    const b = { kind: 'spread', team: sideOf(r[1]), line: Number(r[3]) - 0.5, yes: true };
    return l.outcome === r[1] ? b : flip(b);
  }
  return { kind: 'winner', team: sideOf(l.outcome), line: 0, yes: true };
}
function yesPays(bet, home, away) {
  let hit;
  if (bet.kind === 'total') hit = home + away > bet.line;
  else hit = (bet.team === 'home' ? home - away : away - home) > bet.line;
  return hit === bet.yes;
}

// ---------- hockey ----------
function shareToCome(T, minute, lead) {
  const col = Math.min(3, Math.max(-3, lead)) + 3;
  const M = T.minutes;
  if (minute <= M[0]) return T.r[0][col];
  for (let i = 1; i < M.length; i++) if (minute <= M[i]) {
    const w = (minute - M[i - 1]) / (M[i] - M[i - 1]);
    return T.r[i - 1][col] * (1 - w) + T.r[i][col] * w;
  }
  return T.r[M.length - 1][col];
}
function goalCounts(mean, s, top = 60) {
  const out = new Array(top + 1).fill(0);
  for (const [f, w] of [[1 - s, 1 / 6], [1, 2 / 3], [1 + s, 1 / 6]]) {
    let p = Math.exp(-mean * f);
    for (let k = 0; k <= top; k++) { out[k] += w * p; p *= (mean * f) / (k + 1); }
  }
  return out;
}
function hockeyChance(row, bet, T) {
  const sc = row.score, h0 = sc ? sc.home : 0, a0 = sc ? sc.away : 0;
  const minute = sc ? 20 * (sc.period - 1) + 20 - sc.secondsLeft / 60 : 0;
  const mean = (E, lead) => shareToCome(T, minute, lead) * T.avg * (E / T.avg) ** T.g;
  const H = goalCounts(mean(row.before.expectedGoals.home, h0 - a0), T.s);
  const A = goalCounts(mean(row.before.expectedGoals.away, a0 - h0), T.s);
  let p = 0;
  for (let i = 0; i < H.length; i++) for (let j = 0; j < A.length; j++) {
    const q = H[i] * A[j], h = h0 + i, a = a0 + j;
    if (h !== a) { if (yesPays(bet, h, a)) p += q; }
    else {
      if (yesPays(bet, h + 1, a)) p += q * T.overtimeHomeWins;
      if (yesPays(bet, h, a + 1)) p += q * (1 - T.overtimeHomeWins);
    }
  }
  if (!sc) return p;
  return 1 / (1 + Math.exp(-T.stretch[bet.kind] * Math.log(p / (1 - p))));
}
function basketChance(row, bet) {
  const b = row.before;
  let p;
  if (bet.kind === 'total') p = 1 - normalCdf((bet.line - b.expectedTotal) / b.sdTotal);
  else {
    const m = bet.team === 'home' ? b.expectedMarginHome : -b.expectedMarginHome;
    p = 1 - normalCdf((bet.line - m) / b.sdMargin);
  }
  return bet.yes ? p : 1 - p;
}

// ---------- coins ----------
function readCoin(row) {
  const l = row.listing;
  const coin = /Bitcoin|\bBTC\b/.test(l.event) ? 'BTC' : /Ethereum|\bETH\b/.test(l.event) ? 'ETH' : null;
  if (!coin) throw new Error(`row ${row.n}: which coin?`);
  const range = /^\$?([\d,.]+)\s*(?:to|-)\s*\$?([\d,.]+)$/.exec(l.outcome);
  if (range) return { coin, lo: money(range[1]), hi: money(range[2]) };
  const ruled = /is above ([\d,.]+) at/.exec(l.rule || '');       // the rule's own number
  const plain = /^\$?([\d,]+(?:\.\d+)?)(?: or above)?$/.exec(l.outcome);
  if (!plain) throw new Error(`row ${row.n}: level not understood`);
  return { coin, lo: ruled ? money(ruled[1]) : money(plain[1]), hi: null };
}
function spanWeight(week, from, to) {
  const MON = Date.UTC(2024, 0, 1); // a Monday, 00:00 UTC
  let sum = 0, t = from;
  while (t < to) {
    const h = Math.floor((t - MON) / HOUR), end = Math.min(to, MON + (h + 1) * HOUR);
    sum += week[((h % 168) + 168) % 168] * (end - t) / HOUR;
    t = end;
  }
  return sum;
}
function coinSpread(row, T) {
  const P = row.coin.lastPrice, t0 = ms(row.coin.priceReadAt);
  const at = (k) => k === 0 ? P : P * (1 + 0.004 * Math.sin(1.7 * k) + 0.002 * Math.cos(0.61 * k));
  const v = (n) => {
    let s = 0;
    for (let k = 0; k < n; k++) s += (Math.log(at(k)) - Math.log(at(k + 1))) ** 2;
    return s / spanWeight(T.week, t0 - n * HOUR, t0);
  };
  const [b0, b1, b2, b3] = T.har;
  const V = Math.exp(b0 + b1 * Math.log(v(24)) + b2 * Math.log(v(168)) + b3 * Math.log(v(720)));
  return Math.sqrt(V * spanWeight(T.week, t0, ms(row.closes)));
}
// chance and range with the coin's log price moved by `move`
function coinView(row, lv, s, T, move = 0) {
  const lnP = Math.log(row.coin.lastPrice) + move;
  const above = (K, d, m) => 1 - studentCdf((Math.log(K) - lnP - d) / (T.scale * s * m), T.df);
  const chance = (d, m) => above(lv.lo, d, m) - (lv.hi === null ? 0 : above(lv.hi, d, m));
  const p = chance(0, 1);
  const nine = [-0.0015, 0, 0.0015].flatMap((d) => [0.85, 1, 1.15].map((m) => chance(d, m)));
  return { p: roundTo(p, 4), low: roundTo(clamp01(Math.min(...nine, p - 0.08)), 4), high: roundTo(clamp01(Math.max(...nine, p + 0.08)), 4) };
}

// ---------- fee, limit, size ----------
function orderFee(row, n, p) {
  if (row.exchange === 'kalshi') return ceilTo(0.07 * n * p * (1 - p), 2);
  return roundTo(Math.max(row.feeRate ?? 0, 0.05) * n * p * (1 - p), 5);
}
const feeAShare = (row, p) => orderFee(row, 100, p) / 100;
function payUpTo(row, near) {
  for (let c = 95; c >= 2; c--) if (near - c / 100 - feeAShare(row, c / 100) >= 0.02 - EPS) return c / 100;
  return null;
}
function coinLines(row, lv, s, T, side, limit, unit) {
  const P = row.coin.lastPrice, need = limit + feeAShare(row, limit) + 0.02;
  const holds = (move) => { const v = coinView(row, lv, s, T, move); return (side === 'yes' ? v.low : 1 - v.high) >= need - EPS; };
  const walk = (sign) => { for (let j = 1; j <= 500; j++) if (!holds(sign * j * 0.0001)) return sign * (j - 1) * 0.0001; return null; };
  const up = (x) => Math.ceil(x / unit - EPS) * unit, down = (x) => Math.floor(x / unit + EPS) * unit;
  let lo = walk(-1), hi = walk(1);
  if (lo === null && hi === null) { lo = -0.05; hi = 0.05; }
  const from = lo === null ? null : up(P * Math.exp(lo)), to = hi === null ? null : down(P * Math.exp(hi));
  return { from, to, room: (from === null || from < P) && (to === null || to > P) };
}

// ---------- clocks ----------
const iso = (t) => new Date(t).toISOString();
function newYork(t) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const o = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${o.year}-${o.month}-${o.day} ${o.hour}:${o.minute}`;
}

// ---------- one row ----------
function card(row, tables) {
  const isCoin = row.league === 'COIN', during = !!row.score, why = [];
  const now = ms(row.now), priceAt = ms(row.priceReadAt), madeAt = ms(row.chanceMadeAt);
  const no = (w) => ({ n: row.n, card: false, why: w });
  if (!(row.bid > 0) || !(row.ask > 0)) return no('bid or ask missing');

  // our chance and its range
  let bet, lv, s, view;
  if (isCoin) {
    lv = readCoin(row); s = coinSpread(row, tables.coins); view = coinView(row, lv, s, tables.coins);
  } else {
    bet = readGame(row);
    const p = roundTo(row.league === 'NHL' ? hockeyChance(row, bet, tables.hockey) : basketChance(row, bet), 4);
    const w = row.league === 'NHL' && during ? { winner: 0.05, total: 0.06, spread: 0.08 }[bet.kind] : 0.08;
    view = { p, low: roundTo(clamp01(p - w), 4), high: roundTo(clamp01(p + w), 4) };
  }

  // the side with more room
  const sides = [
    { side: 'yes', price: roundTo(row.ask, 6), size: row.askSize, near: view.low },
    { side: 'no', price: roundTo(1 - row.bid, 6), size: row.bidSize, near: roundTo(1 - view.high, 4) },
  ].map((x) => ({ ...x, fee: feeAShare(row, x.price) })).map((x) => ({ ...x, room: x.near - x.price - x.fee }));
  const b = sides[1].room > sides[0].room ? sides[1] : sides[0];
  const most = payUpTo(row, b.near);

  if (row.ask - row.bid > 0.10 + EPS) why.push('bid and ask more than 10 cents apart');
  if (b.price < 0.02 - EPS || b.price > 0.95 + EPS) why.push('price outside 2 to 95 cents');
  if (most === null || b.price > most + EPS) why.push('price above the most to pay');
  if (b.size < Math.ceil(25 / b.price - EPS)) why.push('$25 does not fit at the price');

  const priceAge = now - priceAt;
  let endsAt;
  const until = [priceAt + 45 * MIN, madeAt + 60 * MIN];
  if (isCoin) {
    endsAt = ms(row.closes);
    const coinAt = ms(row.coin.priceReadAt), left = endsAt - now;
    if (left < 8 * HOUR) why.push('less than 8 hours to the end');
    if (left > 24 * HOUR) why.push('more than 24 hours to the end');
    if (priceAge > 15 * MIN) why.push('price of the bet over 15 minutes old');
    if (now - coinAt > 15 * MIN) why.push('price of the coin over 15 minutes old');
    if (Math.abs(coinAt - priceAt) > 10 * MIN) why.push('bet and coin prices over 10 minutes apart');
    until.push(coinAt + 40 * MIN, endsAt - 10 * MIN);
  } else {
    const start = ms(row.game.start);
    endsAt = start + (row.league === 'NHL' ? 3.5 : 3) * HOUR;
    if (during) {
      const scoreAt = ms(row.scoreReadAt);
      if (priceAge > 20 * MIN) why.push('price over 20 minutes old');
      if (now - scoreAt > 10 * MIN) why.push('score over 10 minutes old');
      if (Math.abs(scoreAt - priceAt) > 15 * MIN) why.push('price and score over 15 minutes apart');
      until.push(scoreAt + 10 * MIN);
    } else {
      if (start - now <= 10 * MIN) why.push('10 minutes or less to the start');
      if (priceAge > 45 * MIN) why.push('price over 45 minutes old');
      if (row.league === 'NBA' && start - now > 24 * HOUR) why.push('more than 24 hours to the start');
      until.push(start - 10 * MIN);
    }
  }
  if (why.length) return no(why.join('; '));

  // what the card says to pay at most; the coin's line
  let limit = most, line = { from: null, to: null, room: true };
  if (isCoin) {
    limit = Math.min(most, ceilTo(b.price, 2));
    line = coinLines(row, lv, s, tables.coins, b.side, limit, lv.coin === 'BTC' ? 10 : 1);
    if (!line.room) return no('no room for a line to check');
  }

  // how much, out of $100
  const c = b.price + b.fee, longShot = b.price <= 0.20 + EPS;
  const dollars = 100 * Math.min((b.near - c) / (1 - c) / 4, longShot ? 0.01 : 0.05);
  const costOf = (n) => ceilTo(n * b.price + orderFee(row, n, b.price), 2);
  let shares = 0;
  while (shares < b.size && costOf(shares + 1) <= dollars + EPS) shares++;
  if (shares === 0) return no('no whole share fits the amount');
  const cost = costOf(shares);

  // where the side bought pays
  const pays = (yes) => (yes === (b.side === 'yes') ? '1' : '0');
  let wins = '';
  if (isCoin) for (let i = 0; i < 400; i++) { const x = row.coin.lastPrice * (0.9 + 0.0005 * i); wins += pays(x > lv.lo && (lv.hi === null || x <= lv.hi)); }
  else {
    const [a, z] = row.league === 'NHL' ? [0, 8] : [90, 129];
    for (let h = a; h <= z; h++) for (let w = a; w <= z; w++) if (h !== w) wins += pays(yesPays(bet, h, w));
  }
  const named = row.exchange === 'polymarket' && row.listing.otherSide;
  const buy = named ? (b.side === 'yes' ? row.listing.outcome : row.listing.otherSide) : b.side.toUpperCase();
  return {
    n: row.n, card: true, side: b.side, buy, chanceOfYes: view.p, near: b.near, price: b.price, limit,
    fee: roundTo(b.fee, 7), longShot, bigPayout: 1 >= 3 * c - EPS, shares, cost, win: roundTo(shares - cost, 2),
    endsAt: iso(endsAt), goodUntil: iso(Math.min(...until)), endsNewYork: newYork(endsAt), priceNewYork: newYork(priceAt),
    coinFrom: line.from, coinTo: line.to, wins,
  };
}

const folder = process.argv[2];
if (!folder) { console.error('usage: node second.mjs <folder>'); process.exit(1); }
const { tables, rows } = JSON.parse(readFileSync(join(folder, 'cases.json'), 'utf8'));
const out = rows.map((r) => card(r, tables));
writeFileSync(join(folder, 'second.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`${out.filter((x) => x.card).length} cards of ${out.length} rows`);
