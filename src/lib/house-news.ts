// The site's own news count and lean for one company (sources round 3, 2026-12-08), in place of GDELT, which refused
// this site and is never asked again. Counted from the headlines the news pipeline already keeps (news_items: GNews,
// press-release, regulator and markets feeds, tagged to a ticker), so it adds no outside request:
//  - count: distinct headlines a day (syndicated copies of one story count once, headline-tone-v2's syndicationKey),
//    by the UTC day the item was published (or first seen when the feed gave no time);
//  - lean: the mean headline score from the site's own word list (headline-tone-v2.ts, −3 to +3), per day and over 7
//    and 30 days. Untested as a signal: shown as a fact about the wording, in no score.
// The pipeline's feeds and their coverage change over time, so a rise in the count can be a feed added, not more news.
import { headlineToneV2, syndicationKey } from "./headline-tone-v2.ts";

export type HouseRow = { title: string; url: string; source: string; at: string };
export type HouseDay = { day: string; /** null: the pipeline kept nothing at all that day, so no count is claimed. */ n: number | null; lean: number | null };
export type HouseNews = {
  days: HouseDay[];
  perDay7: number | null;
  perDay30: number | null;
  lean7: number | null;
  lean30: number | null;
  headlines7: number;
  /** Full UTC days counted (today is left out) and the newest of them. */
  through: string | null;
  latest: Array<HouseRow & { score: number }>;
};

const DAY = 86400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Counts and lean from kept rows. `active` holds the UTC days on which the pipeline kept any headline for any company:
 * on those days no headline for this one is a real zero; on other days the pipeline was not running and the day is
 * left out (null, never zero). A 7-day rate needs 5 such days, a 30-day rate 15; the lean needs 3 headlines. Pure.
 */
export function houseNews(rows: readonly HouseRow[], now: number, active?: ReadonlySet<string>): HouseNews {
  const today = isoDay(now);
  const seen = new Set<string>();
  const byDay = new Map<string, number[]>();
  const kept: Array<HouseRow & { score: number }> = [];
  for (const r of [...rows].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const t = Date.parse(r.at);
    if (!Number.isFinite(t) || t > now || t < now - 31 * DAY) continue;
    const k = syndicationKey(r.title);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const score = headlineToneV2(r.title).score;
    kept.push({ ...r, score });
    const d = isoDay(t);
    byDay.set(d, [...(byDay.get(d) ?? []), score]);
  }
  const days: HouseDay[] = [];
  for (let i = 30; i >= 1; i--) {
    const d = isoDay(Date.parse(`${today}T00:00:00Z`) - i * DAY);
    const s = byDay.get(d) ?? [];
    const on = s.length > 0 || !active || active.has(d);
    days.push({ day: d, n: on ? s.length : null, lean: s.length ? s.reduce((a, b) => a + b, 0) / s.length : null });
  }
  const window = (n: number) => days.slice(-n);
  const scores = (n: number) => window(n).flatMap((d) => byDay.get(d.day) ?? []);
  const mean = (xs: number[], need: number) => (xs.length >= need ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const rate = (ds: HouseDay[], need: number) => {
    const xs = ds.filter((d) => d.n != null).map((d) => d.n as number);
    return xs.length >= need ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };
  const s7 = scores(7);
  const s30 = scores(30);
  return {
    days,
    perDay7: rate(window(7), 5),
    perDay30: rate(window(30), 15),
    lean7: mean(s7, 3),
    lean30: mean(s30, 3),
    headlines7: s7.length,
    through: days.at(-1)?.day ?? null,
    latest: kept.slice(-8).reverse(),
  };
}

export const leanWord = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "" : x >= 0.34 ? "leaning good" : x <= -0.34 ? "leaning bad" : "mixed");
