// cause2: made-up minute prices whose start is known, for trying both programs before a real one is asked for. No request.
//   node --experimental-strip-types scripts/cause2-made.mjs bars <seed> <how many> <out.json>      stock-days with their bars, papers and truth
//   node --experimental-strip-types scripts/cause2-made.mjs numbers <in.json> <out.json>           what src/lib/cause/minute.ts makes of them
//   node --experimental-strip-types scripts/cause2-made.mjs store <in.json> <dir>                  the same stock-days as the study reads them
//   node --experimental-strip-types scripts/cause2-made.mjs kept <none|on|back> <seed> <dir>       a made-up store for the study: parts and rows
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { nyToUtc } from "../src/lib/halts.ts";
import { closeMinuteOf } from "../src/lib/nyse-calendar.ts";
import { COLS, minutesOf, numbersOf, pack } from "../src/lib/cause/minute.ts";

export function random(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const normal = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
/** Plain days, a weekend between, both changes of the clock, and half days on either side. */
export const DAYS = [["2026-10-14", "2026-10-15"], ["2026-10-30", "2026-11-02"], ["2021-03-12", "2021-03-15"], ["2019-07-03", "2019-07-05"], ["2025-11-26", "2025-11-28"], ["2025-11-28", "2025-12-01"], ["2020-06-04", "2020-06-05"], ["2022-01-14", "2022-01-18"]];
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00`;
export const momentOf = (x, from, to) => Date.parse(nyToUtc(x < 0 ? from : to, hhmm(x < 0 ? x + 1440 : x)));

/** One made-up stock-day. `kind`: step (moves at `start` and stays), creep (from `start` to the close), back (moves, gives it all back, moves again), none. */
export function stockDay(r, from, to, { kind, start, size, busy, noise = 0.0006, p0 = 5 + 95 * r() }) {
  const px = (closeMinuteOf(from) ?? 960) - 1440, zc = closeMinuteOf(to) ?? 960, bars = []; let walk = 0;
  const again = Math.min(zc - 60, Math.max(start + 90, 600));
  const level = (x) => (x < start || kind === "none" ? 0 : kind === "step" ? size : kind === "creep" ? size * Math.min(1, (x - start + 1) / Math.max(1, zc - 30 - start)) : x < start + 30 || x >= again ? size : 0);
  for (let x = px - 60; x < zc; x++) {
    if (x >= px + 240 && x < 240) { x = 239; continue; }
    const open = (x < px) || x >= 570, p = open ? busy : busy * 0.25, now = x >= start && kind !== "none" ? Math.min(1, p * 1.5) : p;
    walk += noise * normal(r);
    if (r() >= now) continue;
    const mid = p0 * Math.exp(level(x) + walk), wide = mid * 0.001 * (1 + 3 * r()), o = mid * (1 + 0.0003 * normal(r)), c = mid * (1 + 0.0003 * normal(r)), h = Math.max(o, c, mid) + wide / 2, l = Math.min(o, c, mid) - wide / 2, burst = x >= start && x < start + 20 && kind !== "none" ? 30 : 1;
    bars.push({ t: momentOf(x, from, to), o, h, l, c, v: Math.round((200 + 4000 * r()) * burst * (x === px ? 50 : 1)), vw: mid });
  }
  return bars;
}
export function made(seed, n) {
  const r = random(seed), out = [], spyOn = {};
  for (const [from, to] of DAYS) spyOn[to] = stockDay(r, from, to, { kind: "none", start: 0, size: 0, busy: 1, noise: 0.0002, p0: 400 });
  for (let i = 0; i < n; i++) {
    const [from, to] = DAYS[i % DAYS.length], px = closeMinuteOf(from) - 1440, zc = closeMinuteOf(to), kind = ["step", "step", "creep", "back", "none"][Math.floor(r() * 5)], busy = [1, 0.8, 0.4, 0.1, 0.02][Math.floor(r() * 5)];
    const where = r(), start = where < 0.3 ? px + 5 + Math.floor(r() * 200) : where < 0.55 ? 245 + Math.floor(r() * 300) : 570 + Math.floor(r() * (zc - 570 - 120)), size = (r() < 0.5 ? 1 : -1) * (0.08 + 0.3 * r());
    const shift = [-30, -3, 0, 4, 45][Math.floor(r() * 5)], raw = start + shift, paperX = raw >= px + 240 && raw < 240 ? (raw < 0 ? px + 230 : 241) : raw, second = Math.floor(r() * 60) * 1000;
    const paper = paperX >= px && paperX < zc ? momentOf(paperX, from, to) + second : null, closed = r() < 0.1 ? Date.parse(nyToUtc(from, "21:15:30")) : null;
    out.push({ from, to, papers: { results: i % 3 === 0 ? (closed ?? paper) : null, news: i % 3 === 1 ? (closed ?? paper) : null }, bars: stockDay(r, from, to, { kind, start, size, busy }), truth: { kind, start, size, busy, paperX } });
  }
  // every ninth stock-day has minutes with a price missing or nought: both programs must leave those minutes out
  out.forEach((d, i) => { if (i % 9 === 4) d.bars.forEach((b, j) => { if (j % 5 === 0) b["ohlc"[(i + j) % 4]] = j % 2 ? null : 0; }); });
  return { spy: spyOn, days: out };
}
export const numbersFor = (m) => m.days.map((d) => numbersOf(d.bars, minutesOf(m.spy[d.to], d.from, d.to), d.from, d.to, d.papers));

/** The made-up stock-days with bars as a store, each called what its day turned out to be. */
export function keptOf(m, dir) {
  const n = numbersFor(m), units = new Map(), rows = [], name = (i) => `Q${String.fromCharCode(65 + Math.floor(i / 676) % 26, 65 + Math.floor(i / 26) % 26, 65 + (i % 26))}`;
  m.days.forEach((d, i) => { const g = n[i][1] / 10_000, u = units.get(d.to) ?? units.set(d.to, { unit: `1:${d.to}:0`, list: 1, from: d.from, to: d.to, symbols: [], body: [] }).get(d.to); u.symbols.push(name(i)); u.body.push(n[i]); rows.push(["drawn", g >= Math.log(1.15) ? "jump" : g <= Math.log(0.85) ? "fall" : i % 2 ? "like" : "ordinary", name(i), d.from, d.to, null, i % 40 ? null : 0.9]); });
  mkdirSync(`${dir}/parts`, { recursive: true });
  writeFileSync(`${dir}/parts/part-0000.json.gz`, gzipSync(JSON.stringify({ v: 1, cols: COLS, next: null, units: [...units.values()].map((u) => ({ ...u, body: pack(u.body).toString("base64") })) })));
  writeFileSync(`${dir}/rows.jsonl`, `${rows.map((q) => JSON.stringify(q)).join("\n")}\n`);
}
/** A made-up store: numbers only, drawn straight, with a known mean from each entry to the close: none, going on, or giving back. */
export function kept(way, seed, dir, sessions) {
  const r = random(seed), drift = way === "on" ? 0.03 : way === "back" ? -0.03 : 0, at = Object.fromEntries(COLS.map((c, i) => [c, i])), bp = (v) => Math.max(-32767, Math.min(32767, Math.round(v * 10_000))), units = [], rows = [];
  sessions.forEach(([from, to], k) => {
    const symbols = [], body = [], mood = 0.004 * normal(r);
    for (let j = 0; j < 26; j++) {
      const s = `T${String.fromCharCode(65 + j)}`, x = new Array(COLS.length).fill(-32768), put = (c, v) => { x[at[c]] = v; }, lotName = j < 9 ? "open" : j < 18 ? "during" : "papers", side = j % 3 === 2 && lotName !== "papers" ? -1 : 1, up = side * (0.05 + 0.25 * r() * r()), rest = side * drift + mood + 0.05 * normal(r), g = up + rest;
      put("status", 0); put("g", bp(g)); put("outRange", 20 + Math.floor(40 * r())); put("outX", 959); put("money", 15_000); put("evening", 10); put("early", 40); put("regular", r() < 0.1 ? 30 : 300); put("openX", 570); put("prevX", -481);
      for (const c of ["20:00", "7:00", "8:00", "9:30", "open", "+1", "+5", "+15", "+30", "+60", "12:00"]) { put(`g@${c}`, bp(c === "20:00" || c === "7:00" ? 0 : up)); put(`money@${c}`, 3000); }
      for (const [c, m] of [["20:00", 240], ["7:00", 421], ["8:00", 481], ["open", 571], ["+1", 572], ["+5", 576], ["+15", 586], ["+30", 601], ["+60", 631], ["12:00", 721]]) { put(`in@${c}`, bp(up)); put(`inX@${c}`, m); put(`inRange@${c}`, 20 + Math.floor(60 * r())); put(`spy@${c}`, bp(mood)); }
      put("lastStart", 480); put("beforeLast", 470); put("firstHold", 480); put("beforeFirst", 470); put("burst", 480);
      if (lotName === "papers") { const p = j % 2 ? "news" : "results", when = 480 + [-30, 0, 20][Math.floor(3 * r())]; put(`${p}X`, when); put(`${p}Before`, 0); for (const m of [1, 5, 15, 60]) { put(`${p}G+${m}`, bp(up)); put(`${p}In+${m}`, bp(up)); put(`${p}InX+${m}`, when + m + 1); put(`${p}InRange+${m}`, 30); put(`${p}Spy+${m}`, bp(mood)); } rows.push(["papers", p, s, from, to, null]); }
      else rows.push([lotName, side > 0 ? "up" : "down", s, from, to, null]);
      if (g >= Math.log(1.15)) rows.push(["moves", "jump", s, from, to, null]);
      symbols.push(s); body.push(x);
    }
    units.push({ unit: `2:${to}:0`, list: 2, from, to, symbols, body: pack(body).toString("base64"), k });
  });
  mkdirSync(`${dir}/parts`, { recursive: true });
  writeFileSync(`${dir}/parts/part-0000.json.gz`, gzipSync(JSON.stringify({ v: 1, cols: COLS, next: null, units })));
  writeFileSync(`${dir}/rows.jsonl`, `${rows.map((q) => JSON.stringify(q)).join("\n")}\n`);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [what, a, b, c] = process.argv.slice(2);
  if (what === "bars") writeFileSync(c, JSON.stringify(made(Number(a), Number(b))));
  else if (what === "numbers") writeFileSync(b, JSON.stringify({ cols: COLS, rows: numbersFor(JSON.parse(readFileSync(a, "utf8"))) }));
  else if (what === "store") keptOf(JSON.parse(readFileSync(a, "utf8")), b);
  else if (what === "kept") { const { nextSession } = await import("../src/lib/nyse-calendar.ts"), sessions = []; for (const [f, z] of [["2020-01-02", "2022-12-28"], ["2025-01-02", "2026-11-27"]]) for (let d = f; d < z; ) { const e = nextSession(d); sessions.push([d, e]); d = e; } kept(a, Number(b), c, sessions); }
  else throw new Error("bars, numbers, store or kept");
}
