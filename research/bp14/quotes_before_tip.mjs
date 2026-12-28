// bp14: do Kalshi's men's college basketball games carry a usable bid and ask before tip-off? Actions only, through the
// read-only export route, in the database window. Counts and spreads only: whether a result exists, never which way it
// went, and no forecast is compared with anything.
//   node --experimental-strip-types research/bp14/quotes_before_tip.mjs
// Usable = the frozen flag rule's own test (bet-models/mismatch.ts): 0 < bid < ask < 1 and a spread of 10 cents or less.
// Tip-off is not stored. Kalshi's listed close for these games looks like tip-off plus 48 hours, so tip-off is INFERRED as
// close less 48 hours, and the script prints how often that lands on the game's own day in the ticker (US Eastern).
import { MAX_SPREAD } from "../../src/lib/bet-models/mismatch.ts";

const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 400; };
const SERIES = "KXNCAAMBGAME", HOUR = 3600_000;
const START = { bet_results: ["kalshi", SERIES], bet_marks: ["kalshi", SERIES, "2000-01-01"], bet_snaps: ["kalshi", SERIES, "2000-01-01T00:00:00Z"] };
let pages = 0;

async function series(table) {
  const out = [];
  let after = START[table], fails = 0;
  for (;;) {
    while (!inWindow()) await sleep(5000);
    const url = `${base}?backup=page&table=${table}&limit=5000&after=${encodeURIComponent(JSON.stringify(after))}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(110_000) }).catch(() => null);
    if (!res || res.status !== 200) {
      if (++fails > 6) throw new Error(`the export answered ${res?.status ?? "nothing"} for ${table}`);
      await sleep(15_000);
      continue;
    }
    const page = await res.json();
    pages += 1;
    const rows = page.lines.map((l) => JSON.parse(l));
    for (const r of rows) if (r.venue === "kalshi" && String(r.id).startsWith(`${SERIES}-`)) out.push(r);
    const last = rows.at(-1);
    if (page.done || !last || last.venue !== "kalshi" || !String(last.id).startsWith(SERIES)) return out;
    after = page.next;
    await sleep(400);
  }
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const gameOf = (id) => String(id).split("-").slice(0, 2).join("-");
const dayOf = (game) => { const m = game.match(/-(\d{2})([A-Z]{3})(\d{2})/); const i = m ? MONTHS.indexOf(m[2]) : -1; return i < 0 ? null : `20${m[1]}-${String(i + 1).padStart(2, "0")}-${m[3]}`; };
const eastern = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const usable = (r) => r.bid != null && r.ask != null && r.bid > 0 && r.ask < 1 && r.ask > r.bid && r.ask - r.bid <= MAX_SPREAD + 1e-9;
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const q = (xs, p) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] : null);
const spreads = (rows) => { const s = rows.filter(usable).map((r) => Math.round((r.ask - r.bid) * 1000) / 10); return { n: s.length, centsMedian: q(s, 0.5), cents75: q(s, 0.75), cents90: q(s, 0.9) }; };

const results = await series("bet_results"), marks = await series("bet_marks"), snaps = await series("bet_snaps");
const settled = new Set(results.filter((r) => r.yes != null).map((r) => gameOf(r.id)));
const tip = new Map();
let onDay = 0, dated = 0;
for (const m of marks) if (!tip.has(gameOf(m.id)) || m.day > tip.get(gameOf(m.id)).seen) tip.set(gameOf(m.id), { seen: m.day, at: Date.parse(m.closes_at) - 48 * HOUR });
for (const [g, t] of tip) if (dayOf(g)) { dated += 1; if (eastern(t.at) === dayOf(g)) onDay += 1; }

// Daily marks: the last one written on a UTC day before the game's own day (surely before tip-off), by settled game.
const lastBefore = new Map(), sameDay = new Set();
for (const m of marks) {
  const g = gameOf(m.id), d = dayOf(g);
  if (!d) continue;
  if (m.day === d) sameDay.add(g);
  if (m.day >= d) continue;
  const was = lastBefore.get(m.id);
  if (!was || m.day > was.day) lastBefore.set(m.id, m);
}
const markGames = new Map();
for (const m of lastBefore.values()) markGames.set(gameOf(m.id), [...(markGames.get(gameOf(m.id)) ?? []), m]);
const settledWith = [...settled].filter((g) => markGames.has(g)), settledUsable = settledWith.filter((g) => markGames.get(g).some(usable));
const byDay = {};
for (const g of settled) { const d = dayOf(g) ?? "?"; const x = (byDay[d] ??= [0, 0, 0]); x[0] += 1; if (markGames.has(g)) x[1] += 1; if (settledUsable.includes(g)) x[2] += 1; }

// Timed reads (kept 30 hours): for games whose inferred tip-off has passed and lies inside what is kept, the last read
// at least this long before tip-off, and whether it was 30 minutes old or less at that moment.
const now = Date.now(), first = Math.min(...snaps.map((s) => Date.parse(s.at)));
const reads = new Map();
for (const s of snaps) reads.set(gameOf(s.id), [...(reads.get(gameOf(s.id)) ?? []), { ...s, t: Date.parse(s.at) }]);
const timed = {};
for (const h of [0, 1, 3, 6]) {
  let games = 0, any = 0, fresh = 0, ok = 0;
  const kept = [];
  for (const [g, t] of tip) {
    const cut = t.at - h * HOUR;
    if (!(t.at <= now && cut - HOUR >= first)) continue;
    games += 1;
    const r = (reads.get(g) ?? []).filter((x) => x.t <= cut).sort((a, b) => b.t - a.t)[0];
    if (!r) continue;
    any += 1;
    if (cut - r.t <= HOUR / 2) { fresh += 1; if (usable(r)) { ok += 1; kept.push(r); } }
  }
  timed[`${h}h before`] = { games, anyRead: any, readWithin30min: fresh, usable: ok, usablePct: pct(ok, games), spread: spreads(kept) };
}
// Second look (after the first run, 10:00Z on 12-28, found no game inside the 30 kept hours: the holiday pause). A mark
// written on a UTC day before the inferred tip-off's UTC day is before tip-off too: that adds evening games, whose
// tip-off falls after midnight UTC. And what the timed reads hold for games still to come.
const sure = new Map(), utc = (ms) => new Date(ms).toISOString().slice(0, 10);
for (const m of marks) { const g = gameOf(m.id); if (dayOf(g) && m.day < utc(tip.get(g).at)) sure.set(g, [...(sure.get(g) ?? []), m]); }
const evening = [...settled].filter((g) => tip.has(g) && utc(tip.get(g).at) > dayOf(g));
const sureSettled = [...settled].filter((g) => sure.has(g));
const lastDay = (g) => { const d = sure.get(g).map((m) => m.day).sort().at(-1); return sure.get(g).filter((m) => m.day === d); };
const gameDay = marks.filter((m) => settled.has(gameOf(m.id)) && m.day === dayOf(gameOf(m.id)));
const coming = [...tip].filter(([, t]) => t.at > now).map(([g, t]) => ({ g, at: t.at, reads: (reads.get(g) ?? []).filter((r) => r.t < t.at) }));
const read = coming.filter((c) => c.reads.length);
const last = read.map((c) => c.reads.sort((a, b) => b.t - a.t)[0]);
const second = {
  eveningSettled: evening.length, eveningMarkedBefore: evening.filter((g) => sure.has(g)).length, eveningUsable: evening.filter((g) => sure.has(g) && lastDay(g).some(usable)).length,
  anySettledMarkedBefore: sureSettled.length, anyUsable: sureSettled.filter((g) => lastDay(g).some(usable)).length, spread: spreads(sureSettled.flatMap(lastDay)),
  gameDayMarks: { rows: gameDay.length, games: new Set(gameDay.map((m) => gameOf(m.id))).size, usableGames: new Set(gameDay.filter(usable).map((m) => gameOf(m.id))).size, spread: spreads(gameDay) },
  coming: { games: coming.length, byDay: Object.fromEntries([...new Set(coming.map((c) => dayOf(c.g)))].sort().map((d) => [d, coming.filter((c) => dayOf(c.g) === d).length])), withTimedRead: read.length, lastReadUsable: last.filter(usable).length, spread: spreads(last), medianReadsPerMarket: q([...Map.groupBy(read.flatMap((c) => c.reads), (r) => r.id).values()].map((x) => x.length), 0.5) },
};
console.log(JSON.stringify({
  second,
  at: new Date().toISOString(), pages, rows: { results: results.length, marks: marks.length, snaps: snaps.length },
  tipInferred: { games: dated, landsOnTickerDay: onDay, pct: pct(onDay, dated) },
  settledGames: settled.size, markedBeforeGameDay: settledWith.length, usableBeforeGameDay: settledUsable.length, usablePct: pct(settledUsable.length, settled.size),
  settledMarkedOnGameDay: [...settled].filter((g) => sameDay.has(g)).length,
  markSpread: spreads([...lastBefore.values()]), snapsFrom: Number.isFinite(first) ? new Date(first).toISOString() : null, timed,
}, null, 1));
console.log("game day: settled games, marked before the day, usable\n" + Object.entries(byDay).sort().map(([d, x]) => `${d} ${x.join(" ")}`).join("\n"));
