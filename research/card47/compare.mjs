// card47: the site's cards beside the second program's, field by field, and every sentence of a card beside the numbers behind it.
const near = (a, b, e) => (a == null || b == null ? a == b : Math.abs(a - b) <= e), c2 = (p) => `${String(Math.round(p * 1000) / 10)}¢`, $ = (x) => `$${x.toFixed(2)}`;
const ny = (at, o) => new Date(at).toLocaleString("en-US", { timeZone: "America/New_York", ...o }), clock = (at) => ny(at, { hour: "numeric", minute: "2-digit" }).replace(/[  ]/, " ");
/** Both "a times in b" of a sentence, as shares. */
const shares = (t) => [...t.matchAll(/(\d+) times in (\d+)/g)].map((m) => Number(m[1]) / Number(m[2]));
export function compare(cases, ours, second, { readerSays, ENDS }) {
  const bad = [];
  cases.forEach((c, i) => {
    const o = ours[i], s = second[i], say = (f, a, b) => bad.push(`row ${c.n} (${c.league}, ${c.exchange}): ${f}: the site ${JSON.stringify(a)}, the second program ${JSON.stringify(b)}`);
    if (o.card !== s.card) return say("a card", o.card ? true : o.why, s.card ? true : s.why);
    if (!o.card) return;
    for (const [f, e] of [["chanceOfYes", 1.01e-4], ["near", 1.01e-4], ["price", 1e-9], ["limit", 1e-9], ["cost", 1e-9], ["win", 1e-9], ["shares", 0], ["coinFrom", 0], ["coinTo", 0]]) if (!near(o[f], s[f], e)) say(f, o[f], s[f]);
    for (const f of ["side", "longShot", "bigPayout"]) if (o[f] !== s[f]) say(f, o[f], s[f]);
    for (const f of ["endsAt", "goodUntil"]) if (Date.parse(o[f]) !== Date.parse(s[f])) say(f, o[f], s[f]);
    // ---- the words
    const w = o.closed, x = o.row, m = o.more, buy = (/Pick (.+) on (Kalshi|Polymarket)\.$/.exec(w.what) ?? []), has = (f, text, part) => { if (!String(text).includes(part)) say(f, text, part); };
    if (buy[1]?.replace(/"/g, "") !== s.buy) say("what to pick", buy[1], s.buy);
    if (buy[2]?.toLowerCase() !== c.exchange) say("exchange", buy[2], c.exchange);
    const last = c.coin?.lastPrice, wins = (c.league === "COIN" ? ENDS.COIN.map((e) => ({ p: last * e.k })) : ENDS[c.league].map((e) => ({ ...e, home: c.game.home, away: c.game.away }))).map((e) => Number(readerSays(w.what, e))).join("");
    if (wins !== s.wins) say("who wins, read from the sentence", `${[...wins].filter((ch, k) => ch !== s.wins[k]).length} of ${wins.length} ends differ`, "none");
    has("pay up to", w.pay, `${c2(s.limit)} a share. It was ${c2(s.price)} at ${clock(c.priceReadAt).replace(" AM", " a.m.").replace(" PM", " p.m.")} (New York)`);
    has("real money", w.amount, "$0 of real money"); has("amount", w.amount, `${$(s.cost)} out of a made-up $100. You can lose all ${$(s.cost)}.`);
    has("row, amount", x.pay, `Pay up to ${c2(s.limit)}. Practice, buy nothing: ${$(s.cost)} of a made-up $100.`); has("row, pick", x.pick, `Pick ${buy[1]} on ${buy[2]}`);
    has("if right", m["If you are right"], `you win ${$(s.win)} on top of your ${$(s.cost)}`); has("if wrong", m["If you are wrong"], `you lose ${$(s.cost)}. That is ${s.shares} share`);
    const own = s.side === "yes" ? s.chanceOfYes : 1 - s.chanceOfYes, [a, b] = shares(w.why), need = s.price + s.fee, pays = /pays about ([\d.]+) times/.exec(m["Big payout, small chance"] ?? "");
    if (!near(a, own, 0.051)) say("our chance in words", a, own); if (!near(b, need, 0.051)) say("needed chance in words", b, need); if (own > need && a < b) say("the two chances turned round", [a, b], [own, need]);
    if (w.why.includes("more likely wrong than right") !== own < 0.5) say("more likely wrong", w.why, own);
    if (Boolean(pays) !== s.bigPayout || (pays && (Number(pays[1]) > 1 / need + 1e-9 || !near(Number(pays[1]), 1 / need, 0.1)))) say("big payout in words", pays?.[1] ?? null, 1 / need);
    const day = ny(s.endsAt, { month: "short", day: "numeric" }); has("day of the end", m["When it is decided"], `${day}, ${clock(s.endsAt)}`); has("good until", m["When we looked"], `good until ${ny(s.goodUntil, { month: "short", day: "numeric" })}, ${clock(s.goodUntil)}`);
    const hour = clock(s.endsAt).replace(":00", ""), short = hour === "12 PM" ? "noon" : hour === "12 AM" ? "midnight" : hour; has("row, the end", x.ends, `${short} ET`);
    const other = ny(Date.parse(s.endsAt) - (short === "midnight" ? 60_000 : 0), { weekday: "long" }), today = ny(c.now, { weekday: "long" }); if ((other !== today) !== x.ends.includes(other)) say("row, the day", x.ends, other);
    if (c.score) for (const t of [w.note, x.note]) { has("score", t, `${c.game.home} ${c.score.home}`); has("score", t, `${c.game.away} ${c.score.away}`); }
    if (c.coin) { for (const v of [s.coinFrom, s.coinTo]) if (v != null) has("coin line", w.note, `$${v.toLocaleString("en-US")}`); if (!w.what.includes(ny(s.endsAt, { month: "long", day: "numeric" }))) say("day in the question", w.what, s.endsAt); }
  });
  return bad;
}
