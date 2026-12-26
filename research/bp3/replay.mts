// bp3 (2026-12-26): replays props-book-v1/v2 and props-count-v1 over an export of the estimates table, to count how
// often each would speak and how far it would move ours. COUNTS AND MOVES ONLY: it reads Props crowd rows' subject,
// made_at, detail.ours / label / title, props-book rows' book fields (ticker, threshold, book, bookAt) and game line
// rows' implied points; never hit, outcome, graded_at, quoted or a pair's Kalshi fields. The season record is the
// committed one (src/lib/nfl-season.ts, later than most rows: a replay, not what the write saw); no injury report.
//   node --experimental-strip-types research/bp3/replay.mts <estimates.ndjson>
import { readFileSync } from "node:fs";
const root = new URL("../../src/lib/", import.meta.url).href;
const { nflSeason } = await import(root + "nfl-season.ts");
const { bookChallenger, matchPid } = await import(root + "bp3/props-book.ts");
const { countChallenger } = await import(root + "bp3/props-count.ts");
const { propsResults } = await import(root + "props-results.ts");
const cal = propsResults.calibration;
type Row = { kind: string; subject: string; slot: string; made_at: string; detail: Record<string, unknown> };
const last = new Map<string, Row>();
const books: Array<{ ticker: string; threshold: number; book: number; bookAt: string }> = [];
const lines: Array<{ game: string; madeAt: string; homeImplied: number | null; awayImplied: number | null }> = [];
const iso = (s: string) => new Date(Date.parse(s.replace(/(\.\d{3})\d+/, "$1"))).toISOString();
for (const text of readFileSync(process.argv[2], "utf8").split("\n")) {
  if (!text) continue;
  const r = JSON.parse(text) as Row;
  const d = r.detail ?? {};
  if (r.kind === "crowd" && d.group === "Props") {
    const was = last.get(r.subject);
    if (!was || r.made_at > was.made_at) last.set(r.subject, { kind: r.kind, subject: r.subject, slot: r.slot, made_at: r.made_at, detail: { ours: d.ours, label: d.label, title: d.title } });
  } else if (r.kind === "props-book" && typeof d.ticker === "string") books.push({ ticker: d.ticker, threshold: Number(d.threshold), book: Number(d.book), bookAt: String(d.bookAt) });
  else if (r.kind === "game" && r.slot === "line" && d.homeImplied != null) lines.push({ game: String(d.game), madeAt: iso(r.made_at), homeImplied: Number(d.homeImplied), awayImplied: Number(d.awayImplied) });
}
const STAT: Record<string, "rush" | "recyds" | "rec"> = { rush: "rush", "rec yds": "recyds", recyds: "recyds", rec: "rec", receptions: "rec" };
const src = { book: 0, game: 0, silent: 0 };
const why = new Map<string, number>();
const moveBook: number[] = [];
const moveGame: number[] = [];
const v2v1: number[] = [];
const count = { rec: 0, spoke: 0 };
const moveCount: number[] = [];
for (const row of last.values()) {
  const m = String(row.detail.label ?? "").match(/^(.*) (\d+)\+ (.*)$/);
  const ours = typeof row.detail.ours === "number" ? row.detail.ours : null;
  if (!m || ours == null) continue;
  const stat = STAT[m[3]];
  if (!stat) continue;
  const teams = row.subject.split("-")[1]?.slice(7) ?? "";
  const pid = matchPid(nflSeason, m[1], teams);
  let team = "";
  if (pid) for (const g of nflSeason.games) for (const l of g.lines) if (l.pid === pid) team = l.team;
  const game = [{ key: `x|${teams}`, label: String(row.detail.title ?? ""), rows: [{ player: m[1], team, stat, threshold: Number(m[2]), ours, ticker: row.subject }] }];
  const at = Date.parse(iso(row.made_at));
  const x = bookChallenger(game, nflSeason, cal, books, lines, at).get(row.subject)!;
  if (x.oursBook == null) { src.silent += 1; why.set(x.bookWhy, (why.get(x.bookWhy) ?? 0) + 1); }
  else {
    src[x.bookSrc] += 1;
    (x.bookSrc === "book" ? moveBook : moveGame).push(Math.abs(x.oursBook - ours));
    if (x.bookSrc === "book") v2v1.push(Math.abs((x.oursBook2 as number) - x.oursBook));
  }
  if (stat === "rec") {
    count.rec += 1;
    const c = countChallenger(game, nflSeason, [], null, lines, at).get(row.subject)!;
    if (c.oursCount != null) { count.spoke += 1; moveCount.push(Math.abs(c.oursCount - ours)); }
  }
}
const q = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(p * (xs.length - 1))].toFixed(4) : "none");
const share = (xs: number[], t: number) => (xs.length ? (xs.filter((v) => v >= t).length / xs.length).toFixed(3) : "none");
console.log(JSON.stringify({
  lastRows: last.size, books: books.length, gameLines: lines.length, source: src, silentWhy: Object.fromEntries([...why].sort((a, b) => b[1] - a[1]).slice(0, 6)),
  bookMove: { n: moveBook.length, p50: q(moveBook, 0.5), p90: q(moveBook, 0.9), atLeast002: share(moveBook, 0.02) },
  gameMove: { n: moveGame.length, p50: q(moveGame, 0.5), p90: q(moveGame, 0.9), atLeast0005: share(moveGame, 0.005) },
  v2MinusV1: { n: v2v1.length, p50: q(v2v1, 0.5), p90: q(v2v1, 0.9), within001: v2v1.length ? (v2v1.filter((v) => v <= 0.01).length / v2v1.length).toFixed(3) : "none" },
  count: { ...count, p50: q(moveCount, 0.5), p90: q(moveCount, 0.9), atLeast002: share(moveCount, 0.02) },
}, null, 1));
