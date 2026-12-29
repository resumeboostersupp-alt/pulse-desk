// tests round 2: source stamp to first use, for stores outside the forward table. Actions only, inside the database window, read only:
//   SITE=... CRON_SECRET=... node --experimental-strip-types research/tests/round2-other-tables.mjs OUT.json
// 1. Every company filing in the scoring export: the SEC's acceptance time against the close of the session it is first used in.
// 2. The daily prices kept for bets: when the price was taken against its day and the bet's closing time. Prices are dropped on reading.
// 3. Names that joined or left the exchanges' lists: the day named against the time the site wrote it.
// The rows traced by hand-made rule: the twenty lowest sha256("tests2|" + kind + "|" + key), then the forced ones.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { isTradingDay, newYork, stockClose, addDay } from "../../src/lib/tests2/known.ts";

const H = { Authorization: `Bearer ${process.env.CRON_SECRET}` }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ask = async (q, end) => {
  for (let n = 1; n <= 4; n++) {
    for (;;) { const s = Math.floor(Date.now() / 1000) % 1800; if (s >= 20 && s < 480) break; await sleep(5000); }
    const res = await fetch(`${process.env.SITE}/api/jobs?${q}`, { headers: H, signal: AbortSignal.timeout(180_000) }).catch(() => null);
    if (res?.ok) return res;
    if (end && res?.status === 404) return null;
    if (res && [401, 403, 418, 429, 451].includes(res.status)) throw new Error(`refused (${res.status}): stopped, not asked again`);
    await sleep(5000 * n);
  }
  throw new Error(`${q.slice(0, 60)} did not answer`);
};
const hash = (kind, key) => createHash("sha256").update(`tests2|${kind}|${key}`).digest("hex").slice(0, 16);
const keep = (list, x, n = 20) => { list.push(x); if (list.length > 300) list.sort((a, b) => (a.h < b.h ? -1 : 1)).splice(n); };
const first = (list, n = 20) => list.sort((a, b) => (a.h < b.h ? -1 : 1)).slice(0, n);
/** The first session whose close comes after a moment: the earliest close anyone could act at. */
const firstClose = (ms) => { let d = new Date(ms - 6 * 3600_000).toISOString().slice(0, 10); while (!isTradingDay(d) || stockClose(d) <= ms) d = addDay(d); return d; };
const out = { at: new Date().toISOString() };

const f = { rows: 0, noStamp: 0, noSession: 0, usedBeforePublic: 0, sameDayAsAccepted: 0, laterThanNeeded: 0, afterTheClose: 0, afterTheCloseUsedSameDay: 0, dayFiledIsNotDayAccepted: 0, unclearCalendar: 0, eg: [], traced: [], late: [], half: [], clocks: [] };
const HALF = new Set(["2024-07-03", "2024-11-29", "2024-12-24", "2025-07-03", "2025-11-28", "2025-12-24", "2026-11-27", "2026-12-24"]), CLOCK = new Set(["2025-03-10", "2025-11-03", "2026-03-09", "2026-11-02"]);
for (let p = 0; ; p++) {
  const res = await ask(`filings=export&part=${p}`, true);
  if (!res) break;
  for (const line of gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8").split("\n")) {
    if (!line) continue;
    const r = JSON.parse(line), t = r.accepted_at ? Date.parse(r.accepted_at) : NaN;
    f.rows++;
    if (!Number.isFinite(t)) { f.noStamp++; continue; }
    if (!r.entry_session) { f.noSession++; continue; }
    // The hand-typed calendar of known.ts begins in 2024; earlier filings are checked against the entry day's own 16:00 only.
    const own = new Date(t).toISOString() >= "2024", close = stockClose(r.entry_session);
    const accDay = new Date(t - (newYork("2026-01-01", 0) - Date.parse("2026-01-01T00:00:00Z"))).toISOString().slice(0, 10);
    if (close <= t) { f.usedBeforePublic++; if (f.eg.length < 10) f.eg.push({ accession: r.accession, form: r.form, accepted: r.accepted_at, used: r.entry_session }); }
    if (accDay === r.entry_session) f.sameDayAsAccepted++;
    if (r.filed && r.filed !== accDay) f.dayFiledIsNotDayAccepted++;
    if (!own) { f.unclearCalendar++; continue; }
    const need = firstClose(t), after = isTradingDay(accDay) && t >= stockClose(accDay);
    if (r.entry_session > need) f.laterThanNeeded++;
    if (after) { f.afterTheClose++; if (r.entry_session === accDay) f.afterTheCloseUsedSameDay++; }
    const x = { h: hash("filing", r.accession), form: r.form, filed: r.filed, accepted: r.accepted_at, used: r.entry_session, earliest: need, ok: r.entry_session >= need };
    keep(f.traced, x);
    if (after || (r.filed && r.filed !== accDay)) keep(f.late, x);
    if (HALF.has(accDay)) keep(f.half, x);
    if (CLOCK.has(accDay)) keep(f.clocks, x);
  }
}
for (const k of ["traced", "late", "half", "clocks"]) f[k] = first(f[k]);
out.filings = f;

// Twenty places in the table chosen by hash, two hundred rows from each.
const m = { rows: 0, noTime: 0, dayIsNotItsTime: 0, afterClosing: 0, under6hBefore: 0, eg: [], traced: [] };
const places = Array.from({ length: 20 }, (_, i) => { const h = createHash("sha256").update(`tests2|bet mark place|${i}`).digest("hex"); return i % 2 ? ["kalshi", `KX${String.fromCharCode(65 + (parseInt(h.slice(0, 4), 16) % 26))}${String.fromCharCode(65 + (parseInt(h.slice(4, 8), 16) % 26))}`, "2020-01-01"] : ["polymarket", String(parseInt(h.slice(0, 8), 16)).slice(0, 6), "2020-01-01"]; });
for (const c of places) {
  const page = await (await ask(`backup=page&table=bet_marks&limit=200&after=${encodeURIComponent(JSON.stringify(c))}`)).json();
  for (const line of page.lines) {
    const { venue, id, day, marked_at, closes_at } = JSON.parse(line);
    m.rows++;
    const t = marked_at ? Date.parse(marked_at) : NaN, end = Date.parse(closes_at);
    if (!Number.isFinite(t)) { m.noTime++; if (Date.parse(`${day}T00:00:00Z`) > end) m.afterClosing++; continue; }
    if (new Date(t).toISOString().slice(0, 10) !== day) m.dayIsNotItsTime++;
    if (t > end) { m.afterClosing++; if (m.eg.length < 10) m.eg.push({ venue, id, day, marked_at, closes_at }); }
    else if (end - t < 6 * 3600_000) m.under6hBefore++;
    keep(m.traced, { h: hash("bet mark", `${venue}|${id}|${day}`), venue, day, marked_at, closes_at, ok: t <= end });
  }
}
m.traced = first(m.traced);
out.betMarks = m;

const l = { rows: 0, writtenBeforeItsDay: 0, writtenOver2DaysLater: 0, byEvent: {}, traced: [] };
for (let after = null; ; ) {
  const page = await (await ask(`backup=page&table=listing_events&limit=2000${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ""}`)).json();
  for (const line of page.lines) {
    const { day, symbol, event, at } = JSON.parse(line), t = Date.parse(at), d = (t - Date.parse(`${day}T00:00:00Z`)) / 86_400_000;
    l.rows++;
    const e = (l.byEvent[event] ??= { rows: 0, mostDaysLater: 0 });
    e.rows++; e.mostDaysLater = Math.max(e.mostDaysLater, Math.round(d * 10) / 10);
    if (d < 0) l.writtenBeforeItsDay++;
    if (d > 2) l.writtenOver2DaysLater++;
    keep(l.traced, { h: hash("listing", `${day}|${symbol}|${event}`), day, event, at });
  }
  if (page.done) break;
  after = page.next;
}
l.traced = first(l.traced);
out.listings = l;
writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
const brief = (x) => Object.fromEntries(Object.entries(x).filter(([, v]) => !Array.isArray(v)));
console.log(JSON.stringify({ filings: brief(f), betMarks: brief(m), listings: brief(l) }, null, 1));
