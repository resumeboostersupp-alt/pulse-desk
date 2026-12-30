// cause2: the story clock on what the site already holds (/api/jobs?cause=spread). No request leaves. It reads the drawn
// windows of past stories, the live reader's own rows, our newswire's items and the SEC's acceptance times, and gives back
// counts and minutes only: never a headline, and no price is read at all.
import type { Sql } from "../db.ts";
import { trueAcceptedSql } from "../filings/clock.ts";
import { newYorkNow, nextSession } from "../nyse-calendar.ts";
import { nyToUtc } from "../halts.ts";
import { pairTest, sameWords } from "./clock.ts";
import { MOST_TICKERS, unpack64 } from "./stories.ts";
import * as S from "./story-clock.ts";

const MIN = 60_000, WIRES = ["prnewswire", "globenewswire", "newswire-ca"];
const ms = (v: unknown): number => (v instanceof Date ? v.getTime() : Date.parse(String(v)));
const month = (t: number): string => new Date(t).toISOString().slice(0, 7);
type Told = { at: number; h: string; t: string[]; site: string };

/** Every wire release beside the first story with its words on its ticker, from an hour before it to three days after. */
export function pairsOf(wire: ReadonlyArray<{ t: string; at: number; title: string }>, stories: readonly Told[]): Array<S.Pair & { site: string }> {
  const by = new Map<string, Told[]>(), best = new Map<string, S.Pair & { site: string }>();
  for (const s of stories) for (const t of s.t) (by.get(t) ?? by.set(t, []).get(t)!).push(s);
  for (const w of wire) {
    const { day } = newYorkNow(w.at), bell = Date.parse(nyToUtc(nextSession(day), "09:30:00") as string);
    for (const s of by.get(w.t) ?? []) {
      const late = (s.at - w.at) / MIN; if (late < -60 || late > 4320 || !sameWords(s.h, w.title)) continue;
      const k = `${w.title}|${Math.floor(w.at / MIN)}`, had = best.get(k); if (!had || late < had.late) best.set(k, { late, sameDay: newYorkNow(s.at).day === day || (s.at >= w.at && s.at < bell), site: s.site });
    }
  }
  return [...best.values()];
}

export async function storySpread(sql: Sql) {
  const past: Told[] = [];
  for (let after = ""; ; ) {
    const rows = await sql<{ unit: string; body: string }>`select unit, encode(body, 'base64') as body from cause_news where body is not null and unit > ${after} order by unit limit 60`;
    for (const r of rows) for (const s of unpack64(r.body)) past.push({ at: s.made * 1000, h: s.h, t: s.n <= MOST_TICKERS ? s.t : [], site: s.src.split("|")[1] || "none" });
    if (rows.length < 60) break;
    after = rows[rows.length - 1].unit;
  }
  const site = (u: string): string => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return "none"; } };
  const liveRows = await sql.query<{ at: unknown; url: string | null; seen: unknown; title: string }>("select published as at, url, fetched as seen, title from bet_news where source = 'alpaca-news' and published is not null", []);
  const live: Told[] = liveRows.map((r) => ({ at: ms(r.at), h: r.title, t: [], site: site(r.url ?? "") }));
  const wire = (await sql<{ t: string; at: unknown; title: string; source: string }>`select t, published as at, title, source from news_items, unnest(tickers) as t where source = any(${WIRES}::text[]) and published is not null`).map((r) => ({ ...r, at: ms(r.at) }));
  const items = [...new Map(wire.map((w) => [`${w.source}|${w.title}|${w.at}`, w])).values()];
  // the live reader keeps no ticker beside a story: its rows are joined by words alone, through the wire's own rarest word
  const word = (h: string) => new Set(h.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((x) => x.length > 3)), count = new Map<string, number>();
  for (const s of live) for (const x of word(s.h)) count.set(x, (count.get(x) ?? 0) + 1);
  const having = new Map<string, Told[]>(); for (const s of live) for (const x of word(s.h)) if ((count.get(x) as number) <= 400) (having.get(x) ?? having.set(x, []).get(x)!).push(s);
  const livePairs = items.flatMap((w) => { const near = new Set([...word(w.title)].flatMap((x) => having.get(x) ?? [])); return pairsOf([{ ...w, t: "*" }], [...near].filter((s) => Math.abs(s.at - w.at) <= 4320 * MIN).map((s) => ({ ...s, t: ["*"] }))); });
  const papers = (await sql.query<{ cik: string; at: unknown; results: boolean }>(`select f.cik, ${trueAcceptedSql("f")} as at, f.items ~ '(^|[^0-9.])2\\.02([^0-9]|$)' as results from sec_filings f where f.form = '8-K' and f.accepted_at is not null and f.filed >= '2026-04-29'`, [])).map((r) => ({ ...r, at: ms(r.at) }));
  // how far the wire stands before the SEC's minute: each paper with the nearest release on its ticker, 12 hours before to 1 after
  const who = new Map<string, string[]>(); for (const w of await sql<{ cik: string; s: string }>`select s.cik, upper(i.value) as s from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null where s.cik is not null and s.kind in ('s', 'a')`) who.set(w.cik, [...(who.get(w.cik) ?? []), w.s, w.s.replace("-", ".")]);
  const wireOn = new Map<string, number[]>(); for (const w of wire) (wireOn.get(w.t) ?? wireOn.set(w.t, []).get(w.t)!).push(w.at);
  const first = wire.reduce((a, w) => Math.min(a, w.at), Infinity), lead = { results: [] as number[], news: [] as number[] }, none = { results: 0, news: 0 };
  for (const p of papers) {
    if (p.at < first + 720 * MIN) continue;
    const d = (who.get(p.cik) ?? []).flatMap((s) => wireOn.get(s) ?? []).map((a) => (p.at - a) / MIN).filter((x) => x >= -60 && x <= 720).sort((a, b) => Math.abs(a) - Math.abs(b)), k = p.results ? "results" : "news";
    if (d.length) lead[k].push(d[0]); else none[k]++;
  }
  // from the SEC's minute to the first story on the ticker after it, in the drawn windows; and how often one stands before
  const story = new Map<string, number[]>(); for (const s of past) for (const t of s.t) (story.get(t) ?? story.set(t, []).get(t)!).push(s.at);
  const afterPaper: number[] = []; let before = 0, seen = 0;
  for (const p of papers) if (p.results) for (const s of new Set(who.get(p.cik) ?? [])) { const near = (story.get(s) ?? []).map((a) => (a - p.at) / MIN).filter((x) => x >= -360 && x <= 1440); if (!near.length) continue; seen++; if (near.some((x) => x < 0)) before++; const later = near.filter((x) => x >= 0); if (later.length) afterPaper.push(Math.min(...later)); }
  const told = [...past, ...live], all = S.spreadOf(told.map((s) => s.at)), pastPairs = pairsOf(wire, past), pairs = [...pastPairs, ...livePairs];
  return {
    registerId: "2026-12-30-cause2-when-the-move-began", minutesOfTheHalfHour: "0 to 29, by the time a story says it was made",
    stories: { all, pastBySite: S.spreadBy(past, (s) => s.site, (s) => s.at), pastByMonth: S.spreadBy(past, (s) => month(s.at), (s) => s.at), liveBySite: S.spreadBy(live, (s) => s.site, (s) => s.at), liveByMonth: S.spreadBy(live, (s) => month(s.at), (s) => s.at) },
    besides: { sec: S.spreadOf(papers.map((p) => p.at)), ourNewswire: S.spreadBy(items, (w) => w.source, (w) => w.at) },
    againstOurNewswire: { past: S.fitFor(pastPairs, all.reading, pairTest(pastPairs.map((p) => p.late)).verdict === "passes"), live: S.fitFor(livePairs, all.reading, pairTest(livePairs.map((p) => p.late)).verdict === "passes"), all: S.fitFor(pairs, all.reading, pairTest(pairs.map((p) => p.late)).verdict === "passes") },
    againstTheSec: { resultsPapersWithAStory: seen, withOneBefore: before, minutesToTheFirstAfter: S.spots(afterPaper) },
    wireBeforeTheSec: { note: "minutes the nearest release stands before the SEC's minute; since our newswire began", results: { ...S.spots(lead.results), noRelease: none.results }, news: { ...S.spots(lead.news), noRelease: none.news } },
    firstSeenByTheSite: S.spots(liveRows.map((r) => (ms(r.seen) - ms(r.at)) / MIN)),
  };
}
