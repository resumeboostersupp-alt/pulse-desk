// algo18: the one reading under 2026-12-29-algo18-own-college-rating-history (part B). Run in Actions only:
//   node --experimental-strip-types research/algo18/study.mjs
// Pages bet_results through the site's read-only export, inside the database window, and keeps the sides of men's college
// basketball games: id, yes or no, and when the result was stored. No price is read.
import { gamesOf, RATING, readRating } from "../../src/lib/algo18/rating.ts";

const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 420; };
const kept = [];
let after = null, rows = 0, pages = 0, fails = 0;
for (;;) {
  while (!inWindow()) await sleep(5000);
  const res = await fetch(`${base}?backup=page&table=bet_results&limit=5000${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ""}`, { headers, signal: AbortSignal.timeout(110_000) }).catch(() => null);
  if (!res || res.status !== 200) {
    if (++fails > 4) throw new Error(`the export answered ${res?.status ?? "nothing"} on page ${pages}`);
    await sleep(15_000);
    continue;
  }
  const page = await res.json();
  for (const line of page.lines) {
    const r = JSON.parse(line);
    rows += 1;
    if (r.venue === "kalshi" && String(r.id).startsWith(`KX${RATING.league}GAME-`)) kept.push({ id: r.id, yes: r.yes ?? null, checkedAt: r.checked_at == null ? null : Date.parse(r.checked_at) });
  }
  pages += 1;
  if (page.done) break;
  after = page.next;
  await sleep(300);
}
console.log(`${rows} rows, ${pages} pages, ${kept.length} sides, ${new Date().toISOString()}`);
const { games, left } = gamesOf(kept);
const round = (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e5) / 1e5 : v);
console.log(JSON.stringify({ registerId: RATING.registerId, version: RATING.version, at: new Date().toISOString(), leftOut: left, partA: "TOO FEW TO TELL: no game with a price is free of an open test; no price was read", partB: readRating(games) }, round, 1));
