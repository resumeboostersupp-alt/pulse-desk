// card44: made-up cards that are over, for the sums of the made-up $100. No game, price or end here is real.
//   node research/card44/cases.mjs > research/card44/cases.json     then: python3 research/card44/second.py
let s = 20270101;
const u = () => (s = (s * 48271) % 2147483647) / 2147483647, day = (i) => new Date(Date.UTC(2031, 0, 5 + i)).toISOString().slice(0, 10);
const card = (i, o = {}) => { const price = o.price ?? 0.5, fee = o.fee ?? 0.02, shares = o.shares ?? 8, d = o.d ?? i; return { key: `c${String(i).padStart(4, "0")}`, day: day(d), endsAt: Date.parse(`${day(d)}T12:00:00Z`) + (o.h ?? 0) * 3600000, cost1: Math.round((price + fee) * 1e6) / 1e6, shares, cost: Math.ceil((price + fee) * shares * 100 - 1e-6) / 100, end: o.end ?? "won", ...(o.filled == null ? {} : { filled: o.filled }), ...(o.by == null ? {} : { by: o.by }) }; };
const many = (n, p, o) => Array.from({ length: n }, (_, i) => { const price = (5 + Math.floor(u() * 75)) / 100, x = u(); return card(i, { price, fee: Math.ceil(0.07 * price * (1 - price) * 10000) / 10000, shares: Math.max(1, Math.floor(4 / price)), d: Math.floor(i / 3), h: (i % 3) + u(), end: x < 0.04 ? "tie" : x < 0.07 ? "off" : x < 0.09 ? "none" : u() < price * p ? "won" : "lost", by: 1 + Math.floor(u() * 5), ...(u() < 0.15 ? { filled: Math.floor((u() * 4) / price) } : {}), ...o }); });
const cases = {
  "no cards at all": [],
  "one card that won": [card(0)],
  "only ties and games called off": [card(0, { end: "tie" }), card(1, { end: "off" }), card(2, { end: "none" })],
  "a tie between a win and a loss": [card(0), card(1, { end: "tie" }), card(2, { end: "lost" })],
  "half filled, and none bought": [card(0, { shares: 9, filled: 4 }), card(1, { shares: 9, filled: 4, end: "lost" }), card(2, { filled: 0 }), card(3, { shares: 3, filled: 9, end: "lost" })],
  "ten losses in a row, then a win": [...Array.from({ length: 10 }, (_, i) => card(i, { end: "lost" })), card(10)],
  "$100 that ran out, and came back": [...Array.from({ length: 26 }, (_, i) => card(i, { end: "lost" })), card(26, { shares: 40, price: 0.2, fee: 0.01 })],
  "exactly used up, never short": Array.from({ length: 20 }, (_, i) => card(i, { price: 0.48, shares: 10, end: "lost" })),
  "handed over in the wrong order": [card(3, { end: "lost" }), card(1), card(2, { end: "lost" }), card(0, { end: "lost" })],
  "close ones both ways": [card(0, { end: "lost", by: 1 }), card(1, { by: 1 }), card(2, { end: "lost", by: 1 }), card(3, { end: "lost", by: 4 }), card(4, { end: "tie", by: 0 })],
  "a long year, a little good": many(400, 1.1), "a long year, a little bad": many(400, 0.9), "a long year, very bad": many(300, 0.3),
};
console.log(JSON.stringify(cases));
