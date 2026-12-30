// cause1: the clock check on what the back-fill has brought (/api/jobs?cause=clock). Reads the site's own store only: the
// drawn windows, the SEC's acceptance times on the right clock, and the site's own newswire items. Counts and minutes come
// back, never a headline. The bars are in clock.ts and in the register.
import type { Sql } from "../db.ts";
import { trueAcceptedSql } from "../filings/clock.ts";
import { nyToUtc } from "../halts.ts";
import * as C from "./clock.ts";
import { liveReader } from "./probe.server.ts";
import { MOST_TICKERS, unpack64 } from "./stories.ts";

const MIN = 60_000, EDGE = C.BAR.shifts * 60 * MIN;
const ms = (v: unknown): number => (v instanceof Date ? v.getTime() : Date.parse(String(v)));
const summerAt = (t: number): boolean => { const d = new Date(t).toISOString().slice(0, 10); return new Date(nyToUtc(d, "12:00:00") as string).getUTCHours() === 16; };

export async function clockCheck(sql: Sql, until: number, now: () => number = Date.now) {
  const wins = await sql<{ unit: string; from_at: unknown; to_at: unknown; symbols: string[] }>`select unit, from_at, to_at, symbols from cause_news where kind = 'pick' and done order by unit`;
  if (!wins.length) return { windows: 0, note: "no window has been read yet" };
  const syms = [...new Set(wins.flatMap((w) => w.symbols))];
  // the site's lists write a share class with a dash, the feed with a dot
  const who = await sql<{ cik: string; s: string }>`select s.cik, replace(upper(i.value), '-', '.') as s from securities s join security_ids i on i.security_id = s.security_id and i.scheme = 'yahoo' and i.valid_to is null where s.cik is not null and s.kind in ('s', 'a') and replace(upper(i.value), '-', '.') = any(${syms}::text[])`;
  const ciks = [...new Set(who.map((w) => w.cik))], nameOf = new Map<string, string[]>();
  for (const w of who) nameOf.set(w.cik, [...(nameOf.get(w.cik) ?? []), w.s]);
  const papers = await sql.query<{ cik: string; at: unknown }>(`select cik, ${trueAcceptedSql("f")} as at from sec_filings f where cik = any($1::text[]) and form = '8-K' and items ~ '(^|[^0-9.])2\\.02([^0-9]|$)' and accepted_at is not null`, [ciks]);
  const when = new Map<string, number[]>();
  for (const p of papers) for (const s of nameOf.get(p.cik) ?? []) when.set(s, [...(when.get(s) ?? []), ms(p.at)]);
  const wire = await sql<{ t: string; at: unknown; title: string }>`select t, published as at, title from news_items, unnest(tickers) as t where source in ('prnewswire', 'globenewswire', 'newswire-ca') and published is not null and t = any(${syms}::text[])`;
  const wires = new Map<string, Array<{ at: number; title: string }>>();
  for (const w of wire) wires.set(w.t, [...(wires.get(w.t) ?? []), { at: ms(w.at), title: w.title }]);

  const found: C.Paper[] = [], pairs = new Map<string, number>(), seen = new Set<string>(), all = new Map<number, { id: number; made: number; src: string }>();
  let used = 0;
  for (let i = 0; i < wins.length; i += 50) {
    if (until - now() < 15_000) break;
    const part = wins.slice(i, i + 50), bodies = new Map((await sql<{ unit: string; body: string }>`select unit, encode(body, 'base64') as body from cause_news where unit = any(${part.map((w) => w.unit)}::text[])`).map((r) => [r.unit, r.body]));
    for (const w of part) {
      const stories = unpack64(bodies.get(w.unit) as string), a = ms(w.from_at), z = ms(w.to_at);
      used++;
      for (const s of stories) all.set(s.id, { id: s.id, made: s.made, src: s.src });
      for (const s of w.symbols) {
        const mine = stories.filter((x) => x.n <= MOST_TICKERS && x.t.includes(s));
        for (const at of when.get(s) ?? []) if (at - EDGE - C.BAR.before * MIN >= a && at + EDGE + C.BAR.after * MIN <= z && !seen.has(`${s}|${at}`)) { seen.add(`${s}|${at}`); found.push({ year: new Date(at).toISOString().slice(0, 4), summer: summerAt(at), at: mine.map((x) => (x.made * 1000 - at) / MIN) }); }
        for (const r of wires.get(s) ?? []) if (r.at >= a && r.at <= z) for (const x of mine) { const d = (x.made * 1000 - r.at) / MIN, k = `${s}|${r.at}`; if (Math.abs(d) <= 1440 && C.sameWords(x.h, r.title) && (!pairs.has(k) || d < (pairs.get(k) as number))) pairs.set(k, d); }
      }
    }
  }
  const A = C.bySeason(found), back = C.backTest([...all.values()]);
  return { registerId: "2026-12-30-cause1-news-archive-and-its-clock", windows: wins.length, used, stories: all.size, againstTheSec: A, againstTheWire: C.pairTest([...pairs.values()]), datedBack: back, firstSeenByTheSite: (await liveReader(sql)).minutesFromMadeToFirstSeen, use: Object.fromEntries([...new Set([...Object.keys(A), ...Object.keys(back)])].sort().map((y) => [y, C.useOf(A[y]?.verdict, back[y]?.verdict)])) };
}
