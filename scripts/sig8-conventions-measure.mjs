// sig8 (W14 of research/models1/audit.md): how far the site's indicator conventions apart actually read, on daily
// histories already on this machine (no network read). Each pair is two figures the site shows for the same stock
// under the same name:
//  - RSI 14: the Swing setups chip (signals.ts snapAt, simple 14-change averages) against the Signal card and the
//    Screener (indicators.ts rsi, Wilder's). Bands: under 30, 30 to 50, 50 to 70, over 70.
//  - ATR 14: the Swing tab's (swing-rules.ts atr, simple mean) against Swing round 2's (indicators.ts atr, Wilder's).
//  - MACD histogram sign: the Explosive list's (explosive-v3.ts macdHist, EMAs seeded with the first close) against
//    the Signal card's and the price chart's (indicators.ts macd, EMAs seeded with an SMA).
//
//   node scripts/sig8-conventions-measure.mjs <cache dir holding entry-oc-yahoo-<SYMBOL>.json> [sessions=500]
//
// Prints one JSON object. Writes nothing.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../src/lib/", import.meta.url).href;
const { snapAt } = await import(`${root}signals.ts`);
const I = await import(`${root}indicators.ts`);
const { atr: simpleAtr } = await import(`${root}swing-rules.ts`);
const { macdHist } = await import(`${root}explosive-v3.ts`);

const dir = process.argv[2];
const SESSIONS = Number(process.argv[3] ?? 500);
if (!dir) {
  console.error("usage: node scripts/sig8-conventions-measure.mjs <cache dir> [sessions]");
  process.exit(2);
}

function bars(file) {
  const r = JSON.parse(readFileSync(file, "utf8"))?.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0];
  if (!r?.timestamp?.length || !q) return null;
  const c = [], h = [], l = [];
  for (let i = 0; i < r.timestamp.length; i++) {
    const ci = q.close?.[i], hi = q.high?.[i], li = q.low?.[i];
    if (!(ci > 0) || !(hi > 0) || !(li > 0)) continue;
    c.push(ci); h.push(Math.max(hi, ci)); l.push(Math.min(li, ci));
  }
  return { c, h, l };
}
const band = (x) => (x < 30 ? 0 : x < 50 ? 1 : x <= 70 ? 2 : 3);
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
const r2 = (x) => (x == null ? null : Math.round(x * 1000) / 1000);

const rsi = { days: 0, bandDiffer: 0, wilderUnder30: 0, simpleAlsoUnder30: 0, simpleUnder30: 0, wilderAlsoUnder30: 0, wilderOver70: 0, simpleAlsoOver70: 0, absGap: [] };
const atr = { days: 0, ratio: [] };
const macd = { days: 0, signDiffer: 0, youngDays: 0, youngSignDiffer: 0 };
let symbols = 0;
for (const f of readdirSync(dir).filter((x) => x.startsWith("entry-oc-yahoo-") && x.endsWith(".json")).sort()) {
  const b = bars(join(dir, f));
  if (!b || b.c.length < 300) continue;
  symbols++;
  const n = b.c.length;
  const wr = I.rsi(b.c, 14);
  const wa = I.atr(b.h, b.l, b.c, 14);
  const mi = I.macd(b.c).hist;
  const me = macdHist(b.c);
  for (let t = Math.max(60, n - SESSIONS); t < n; t++) {
    const s = snapAt(b.c, t)?.rsi;
    const w = wr[t];
    if (s != null && w != null) {
      rsi.days++;
      if (band(s) !== band(w)) rsi.bandDiffer++;
      if (w < 30) { rsi.wilderUnder30++; if (s < 30) rsi.simpleAlsoUnder30++; }
      if (s < 30) { rsi.simpleUnder30++; if (w < 30) rsi.wilderAlsoUnder30++; }
      if (w > 70) { rsi.wilderOver70++; if (s > 70) rsi.simpleAlsoOver70++; }
      rsi.absGap.push(Math.abs(s - w));
    }
    const sa = simpleAtr({ high: b.h, low: b.l, close: b.c }, t, 14);
    if (sa != null && wa[t] != null && wa[t] > 0) { atr.days++; atr.ratio.push(sa / wa[t]); }
    if (mi[t] != null && Number.isFinite(me[t])) { macd.days++; if (Math.sign(mi[t]) !== Math.sign(me[t])) macd.signDiffer++; }
  }
  // A young listing: the first 120 sessions after both MACDs exist (bar 34 on).
  for (let t = 34; t < Math.min(n, 154); t++) {
    if (mi[t] != null && Number.isFinite(me[t])) { macd.youngDays++; if (Math.sign(mi[t]) !== Math.sign(me[t])) macd.youngSignDiffer++; }
  }
}
console.log(JSON.stringify({
  symbols, sessionsEach: SESSIONS,
  rsi: {
    days: rsi.days, bandDiffer: rsi.bandDiffer, bandDifferShare: r2(rsi.bandDiffer / rsi.days),
    medianGap: r2(q(rsi.absGap, 0.5)), p90Gap: r2(q(rsi.absGap, 0.9)),
    wilderUnder30: rsi.wilderUnder30, simpleAlsoUnder30: rsi.simpleAlsoUnder30,
    simpleUnder30: rsi.simpleUnder30, wilderAlsoUnder30: rsi.wilderAlsoUnder30,
    wilderOver70: rsi.wilderOver70, simpleAlsoOver70: rsi.simpleAlsoOver70,
  },
  atr: { days: atr.days, medianSimpleOverWilder: r2(q(atr.ratio, 0.5)), p10: r2(q(atr.ratio, 0.1)), p90: r2(q(atr.ratio, 0.9)) },
  macd: { days: macd.days, signDiffer: macd.signDiffer, youngDays: macd.youngDays, youngSignDiffer: macd.youngSignDiffer, youngShare: r2(macd.youngSignDiffer / macd.youngDays) },
}, null, 1));
