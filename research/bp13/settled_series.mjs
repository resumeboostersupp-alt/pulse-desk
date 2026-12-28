// bp13 (register 2026-12-28-bp13-buy-gate-map-read): settled contracts held, by Kalshi series and by day, for the map's
// "how many settled markets we hold" and the new-family proposal. Actions only, through the read-only export route, in
// the database window. Counts only: whether a result exists, never which way it went.
//   node --experimental-strip-types research/bp13/settled_series.mjs
const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 400; };
const from = new Date(Date.now() - 21 * 86400_000).toISOString().slice(0, 10);
const series = new Map(), recent = new Map(), venues = {};
let after = null, pages = 0, fails = 0;
for (;;) {
  while (!inWindow()) await sleep(5000);
  const url = `${base}?backup=page&table=bet_results&limit=5000${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ""}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(110_000) }).catch(() => null);
  if (!res || res.status !== 200) {
    if (++fails > 6) throw new Error(`the export answered ${res?.status ?? "nothing"} on page ${pages}`);
    await sleep(15_000);
    continue;
  }
  const page = await res.json();
  for (const line of page.lines) {
    const r = JSON.parse(line);
    if (r.yes == null) continue;
    venues[r.venue] = (venues[r.venue] ?? 0) + 1;
    if (r.venue !== "kalshi") continue;
    const s = String(r.id).split("-")[0];
    const ev = String(r.id).split("-").slice(0, 2).join("-");
    const x = series.get(s) ?? { n: 0, events: new Set() };
    x.n += 1; x.events.add(ev); series.set(s, x);
    if (String(r.checked_at).slice(0, 10) >= from) {
      const y = recent.get(s) ?? { n: 0, events: new Set() };
      y.n += 1; y.events.add(ev); recent.set(s, y);
    }
  }
  pages += 1;
  if (page.done) break;
  after = page.next;
  await sleep(400);
}
const top = (m, k) => [...m.entries()].sort((a, b) => b[1].events.size - a[1].events.size).slice(0, k).map(([s, x]) => `${s} ${x.events.size}/${x.n}`);
console.log(JSON.stringify({ pages, settledYesOrNo: venues, kalshiSeries: series.size, from }, null, 1));
console.log("all time, series events/contracts:\n" + top(series, 70).join("\n"));
console.log(`since ${from}:\n` + top(recent, 60).join("\n"));
